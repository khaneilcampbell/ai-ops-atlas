"""Operation Crew Health: Atlas's first collaborative crew (operations.crew_health).

Two Atlas agents, each built only from its own Atlas profile:

  1. ops_review       Andre Thompson (benjaire-ops-monitor) investigates: he picks one read-only Atlas tool
                      at a time (site health, database, mission board, cloud worker, recent failures), reads
                      the counts, and decides what to read next or when to answer (up to 5 steps, one retry).
  2. security_review  Connor Walsh (soc-detection-lead): security risks in Andre's findings. Context: task 1.
  3. action_plan      Andre consolidates both into an ordered plan for Khaneil. Context: tasks 1 and 2.

The records never reach this runtime: the site reads them and turns them into counts and states on each
model call (server/runtime/crew.ts opsAggregate), so the crew sees them as data blocks C1... The tools
here only hand CrewAI the counts the site returned for Andre's step (llm.py Investigation); the site reads
every tool itself. Sequential, no delegation, no memory. Every action is advice; anything that changes
production needs approval.
"""

from __future__ import annotations

from typing import Any

from crewai import Agent, Crew, Process, Task
from crewai.tools import BaseTool
from pydantic import PrivateAttr

from ..policy import RuntimePolicy
from ..profiles import AgentSpec

LEAD = "benjaire-ops-monitor"
SECURITY = "soc-detection-lead"
MEMBERS = (LEAD, SECURITY)
SCHEMAS = {"ops_review": "crew_agent_step", "security_review": "crew_security_review", "action_plan": "crew_action_plan"}


# Andre's read-only Atlas tools (server/runtime/opsTools.ts OPS_TOOLS, same names and meaning).
TOOLS = {
    "site_health": "The site's integration checks (database, n8n, mail, keys) by state only, plus workflow failure counts.",
    "database_health": "Database health: tables, row freshness and ledger checks, by count and state.",
    "mission_board": "Missions by state, and open mission tasks by state with how many of each.",
    "cloud_worker": "The Oracle cloud worker: online or not, heartbeat age, memory and CPU, queued and claimed jobs.",
    "recent_failures": "The last 7 days: failed mission tasks by kind of work, and cloud jobs by state.",
}
MAX_STEPS = 5


class AtlasRecordTool(BaseTool):
    """Read-only. Returns the counts the Atlas site read for this step; it calls nothing itself."""

    _read: Any = PrivateAttr()

    def __init__(self, name: str, description: str, read: Any):
        super().__init__(name=name, description=description)
        self._read = read

    def _run(self, **_: Any) -> str:
        return self._read(self.name)


def tools_for(llm: Any) -> list[BaseTool]:
    return [AtlasRecordTool(n, d, lambda tool: llm.observation("ops_review", tool)) for n, d in TOOLS.items()]


def _agent(spec: AgentSpec, llm: Any, policy: RuntimePolicy, tools: list | None = None) -> Agent:
    return Agent(
        **spec.crewai_kwargs(), llm=llm, tools=tools or [], allow_delegation=False, max_iter=policy.max_iter,
        max_execution_time=policy.max_runtime_s, max_rpm=policy.max_rpm, memory=False, verbose=False, cache=False,
        respect_context_window=True, max_retry_limit=0,
    )


def build(specs: dict[str, AgentSpec], llm: Any, policy: RuntimePolicy, objective: str) -> Crew:
    andre, connor = _agent(specs[LEAD], llm, policy, tools_for(llm)), _agent(specs[SECURITY], llm, policy)
    review = Task(
        name="ops_review",
        description=(
            f"Mission objective: {objective}\n\nInvestigate Atlas's operational health. Read the tools one at a time, "
            "starting with the one most likely to show a problem, and read another when the counts raise a question. "
            "Then give at most eight findings (F1...) with severity, what the counts show, a concrete improvement and "
            "the steps behind it, and list what the counts can't show."
        ),
        expected_output='JSON only: {"overall": "healthy|degraded|failing|unknown", "findings": [{"id": "F1", "title", "severity", "detail", "recommendation", "evidence": ["C1"]}], "unknowns": [str], "confidence": "high|medium|low"}',
        agent=andre,
    )
    security = Task(
        name="security_review",
        description=(
            "Review every finding of the operations analyst for security risk (exposure, credentials, access, "
            "integrity, availability), with mitigations and block ids. Findings with no risk go under no_risk_found."
        ),
        expected_output='JSON only: {"risks": [{"finding": "F1", "risk", "severity", "mitigation", "evidence": ["C1"]}], "no_risk_found": ["F2"], "confidence": "high|medium|low"}',
        agent=connor,
        context=[review],
    )
    plan = Task(
        name="action_plan",
        description=(
            "Consolidate both reviews into an ordered action plan for Khaneil, at most ten steps, each with an owner, "
            "the finding ids behind it, and needs_approval true for anything that changes production, permissions, "
            "spending or sends outside Atlas. Advice only."
        ),
        expected_output='JSON only: {"summary": str, "actions": [{"order": 1, "action", "owner", "from": ["F1"], "needs_approval": bool, "changes_production": bool}], "confidence": "high|medium|low"}',
        agent=andre,
        context=[review, security],
    )
    return Crew(agents=[andre, connor], tasks=[review, security, plan], process=Process.sequential, verbose=False, memory=False, cache=False, max_rpm=policy.max_rpm, share_crew=False, tracing=False)
