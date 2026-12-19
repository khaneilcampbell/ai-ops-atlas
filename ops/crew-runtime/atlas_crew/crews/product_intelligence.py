"""Operation Product Intelligence: Leila's pilot crew (benjaire-product-lab).

Recovered from the six-specialist CrewAI Commerce Pipeline (scripts/brand_crew.py at 230605f), cut to
three calls:

  1. market_research   = Niche Scout + Market Research Analyst (demand, gaps, suitability, willingness
                         to pay, durability, price band). Reads only the evidence the runtime fetched.
  2. product_brief     = Leila's own brief, plus customer-problem validation. Context: task 1 only.
  3. launch_kit        = Brand Strategist + Visual Identity Director + Copywriter/SEO + Launch Planner in
                         ONE call (the old crew used four). Context: tasks 1 and 2. Runs only when the brief
                         isn't a no-go (conditional task).

One Atlas identity (Leila) does all three. The old specialists are task instructions, not agents, so none
of them appears as an Atlas employee. Sequential, no delegation, no tools: the evidence is fetched by
plain code before the crew starts, which is cheaper and safer than letting a model browse.
"""

from __future__ import annotations

import json
from typing import Any

from crewai import Agent, Crew, Process, Task
from crewai.tasks.conditional_task import ConditionalTask
from crewai.tasks.task_output import TaskOutput

from ..policy import MARKETPLACE_RULES, RuntimePolicy
from ..profiles import AgentSpec

AGENT_ID = "benjaire-product-lab"

# Gateway answer shapes, one per task (named so the site can check each answer against its own schema).
SCHEMAS = {"market_research": "crew_market_research", "product_brief": "crew_product_brief", "launch_kit": "crew_launch_kit"}


def parse(raw: str) -> dict[str, Any] | None:
    raw = (raw or "").strip()
    if raw.startswith("```"):
        raw = raw.strip("`").split("\n", 1)[-1]
    try:
        v = json.loads(raw)
    except ValueError:
        start, end = raw.find("{"), raw.rfind("}")
        if start < 0 or end <= start:
            return None
        try:
            v = json.loads(raw[start:end + 1])
        except ValueError:
            return None
    return v if isinstance(v, dict) else None


def not_no_go(output: TaskOutput) -> bool:
    brief = parse(output.raw)
    return bool(brief) and brief.get("decision") != "no_go"


def build(spec: AgentSpec, llm: Any, policy: RuntimePolicy, objective: str, evidence_block: str) -> Crew:
    c = policy.commerce
    rules = MARKETPLACE_RULES.get(c.marketplace, {})
    leila = Agent(
        **spec.crewai_kwargs(), llm=llm, tools=[], allow_delegation=False, max_iter=policy.max_iter,
        max_execution_time=policy.max_runtime_s, max_rpm=policy.max_rpm, memory=False, verbose=False, cache=False,
        respect_context_window=True, max_retry_limit=0,
    )
    research = Task(
        name="market_research",
        description=(
            f"Mission objective: {objective}\n\n"
            "Act as a niche scout and market research analyst. Using ONLY the sources below, find at most three "
            f"digital product opportunities for Benjaire priced between ${c.price_min_usd:g} and ${c.price_max_usd:g} "
            f"on {c.marketplace}. For each, judge: demand signals, competition gaps, digital product suitability, buyer "
            "willingness to pay, and market durability. Cite source ids (E1, E2...) for every judgment. If the sources "
            "don't support a candidate, say so instead of inventing one. Search volumes, trademarks, domains and revenue "
            "were not checked: never state them as facts.\n\n" + evidence_block
        ),
        expected_output=(
            'JSON only: {"question": str, "candidates": [{"name", "demand_signals", "competition_gaps", "digital_suitability", '
            '"willingness_to_pay", "durability", "price_usd": number, "confidence": "high|medium|low", "evidence": ["E1"]}], '
            '"uncertainty": str}'
        ),
        agent=leila,
    )
    brief = Task(
        name="product_brief",
        description=(
            "Write Leila's product brief from the research above. Pick one candidate as the recommendation and decide "
            "go, no_go or needs_evidence. Validate the customer problem: say what evidence shows buyers have it "
            "(validated, partial or unvalidated) and what is still missing. Include a competitor overview, buyer "
            "sentiment, relevant search keywords (as phrases buyers use, no volumes), positioning gaps and the visual "
            "landscape, each with source ids, plus confidence and uncertainty. Advice for Khaneil, not a decision."
        ),
        expected_output=(
            'JSON only: {"recommendation": str, "decision": "go|no_go|needs_evidence", "customer_problem": str, '
            '"problem_validation": {"status": "validated|partial|unvalidated", "signals": [str], "missing": [str]}, '
            '"competitor_overview": str, "buyer_sentiment": str, "keywords": [str], "positioning_gaps": [str], '
            '"visual_landscape": str, "confidence": "high|medium|low", "uncertainty": str, "evidence": ["E1"]}'
        ),
        agent=leila,
        context=[research],
    )
    launch = ConditionalTask(
        name="launch_kit",
        condition=not_no_go,
        description=(
            "In one pass, act as brand strategist, visual identity director, copywriter/SEO strategist and launch "
            "planner for the recommended product. Give: target buyer persona, three store name options, positioning, "
            "tone, a color palette (#RRGGBB), typography, logo direction, mockup style, a listing title formula with "
            f"one example title (at most {rules.get('title_max', 140)} characters), at most {rules.get('tags_max', 13)} "
            f"tags of at most {rules.get('tag_chars_max', 20)} characters, a description template, a review request "
            "message, and a 30-day launch checklist of dated steps (day 1-30). Any step that publishes, charges, pays "
            "or sends anything is marked needs_approval: true. List under unverified everything not checked "
            "(store names, domains, trademarks, keyword volumes)."
        ),
        expected_output=(
            'JSON only: {"persona": str, "store_names": [str], "positioning": str, "tone": str, "palette": ["#RRGGBB"], '
            '"typography": str, "logo_direction": str, "mockup_style": str, "title_formula": str, "example_title": str, '
            '"tags": [str], "description_template": str, "review_request": str, '
            '"checklist_30_days": [{"day": int, "action": str, "needs_approval": bool}], "unverified": [str]}'
        ),
        agent=leila,
        context=[research, brief],
    )
    return Crew(agents=[leila], tasks=[research, brief, launch], process=Process.sequential, verbose=False, memory=False, cache=False, max_rpm=policy.max_rpm, share_crew=False, tracing=False)
