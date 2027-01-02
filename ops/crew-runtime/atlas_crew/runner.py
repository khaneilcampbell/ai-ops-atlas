"""Runs one crew job end to end and returns what the worker reports to Atlas.

  job (from /api/hooks/runtime/claim + context) -> policy -> profile -> evidence -> crew -> checks -> result

The result uses the worker's report shape (status, summary, findings, report_markdown) plus an
`execution` record: correlation, mission, agent and idempotency ids, every model call with tokens and
cost, sources with their hashes and read times, check results, duration and the stop reason if any.
Hidden reasoning and full prompts are not kept; only sizes are.
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Callable

from . import CREWAI_VERSION, RUNTIME_VERSION
from .evidence import EvidenceError, Ledger
from .sandbox_tools import run_sandbox_tools
from .guard import Guard, GuardStop
from .policy import PolicyError, from_envelope
from .profiles import ProfileError, build as build_spec
from .transport import Transport, TransportRefused
from .validate import check_action_plan, check_brand, check_copy, check_launch_plan, check_market, check_niche, check_ops_review, check_security_review, check_visual

WORK = "research.product_intelligence"
OPS_WORK = "operations.crew_health"
WORKS = (WORK, OPS_WORK)
REQUIRED = ("job_id", "mission_id", "agent_id", "correlation_id", "idempotency_key")
_done: dict[str, dict[str, Any]] = {}  # idempotency_key -> result, for this process's lifetime


def kill_switch() -> str | None:
    """Per-runtime switch on the worker host: ATLAS_CREW_RUNTIME must be "on" for any job to start."""
    return None if os.environ.get("ATLAS_CREW_RUNTIME", "").strip().lower() == "on" else "ATLAS_CREW_RUNTIME is not on for this worker."


def run_job(job: dict[str, Any], *, transport: Transport, fetcher: Callable[[str], str], cancelled: Callable[[], str | None] | None = None,
            clock: Callable[[], float] = time.monotonic, now: Callable[[], datetime] = lambda: datetime.now(timezone.utc), require_switch: bool = True,
            sleep: Callable[[float], None] = time.sleep) -> dict[str, Any]:
    missing = [k for k in REQUIRED if not job.get(k)]
    if missing:
        return _fail(job, f"The job is missing {', '.join(missing)}.", [])
    key = job["idempotency_key"]
    if key in _done:
        return {**_done[key], "replayed": True}
    if require_switch and (why := kill_switch()):
        return _fail(job, why, [])
    if job.get("work") not in WORKS:
        return _fail(job, f"This runtime runs {' and '.join(WORKS)}, not {job.get('work')}.", [])
    agent_flags = job.get("flags") or {}
    if agent_flags.get("crew_runtime") is not True:
        return _fail(job, "Atlas hasn't switched the CrewAI runtime on for this agent and mission.", [])
    if job["work"] == OPS_WORK:
        return _run_ops(job, transport=transport, cancelled=cancelled, clock=clock)

    notes: list[str] = []
    events: list[dict[str, Any]] = []
    try:
        policy = from_envelope(job.get("limits"), notes)
        spec = build_spec(job.get("profile") or {}, job["agent_id"])
    except (PolicyError, ProfileError) as e:
        return _fail(job, str(e), notes)

    guard = Guard(policy, clock=clock, cancelled=cancelled, sleep=sleep)
    ledger = Ledger(job.get("allowed_hosts") or [], fetcher, now=now)
    for url in (job.get("sources") or [])[:8]:
        try:
            s = ledger.read(url)
            events.append({"event": "evidence.read", "id": s.id, "url": s.url, "chars": s.chars, "flagged_injection": s.flagged_injection})
        except EvidenceError as e:
            events.append({"event": "evidence.refused", "url": str(url)[:300], "reason": str(e)})
        except Exception as e:  # noqa: BLE001 - a page that can't be read is just missing evidence
            events.append({"event": "evidence.unreachable", "url": str(url)[:300], "reason": why_unreadable(e)})
    if not ledger.sources:
        why = "; ".join(f"{_host(ev['url'])}: {ev['reason']}" for ev in events if ev["event"] in ("evidence.refused", "evidence.unreachable"))[:400]
        return _fail(job, "No source could be read, so there is no evidence to research from. Nothing was sent to a model." + (f" Why: {why}." if why else ""), notes, events=events, guard=guard, ledger=ledger)

    from .crews import product_intelligence as pi  # imported here so stdlib-only tests don't need CrewAI
    from .llm import AtlasLLM

    def prior_for(task: Any) -> dict[str, Any]:
        out = {}
        ctx = getattr(task, "context", None)
        for t in ctx if isinstance(ctx, list) else []:
            raw = getattr(getattr(t, "output", None), "raw", None)
            parsed = pi.parse(raw) if raw else None
            if parsed is not None:
                out[t.name] = parsed
        return out

    sources = [{"url": s.url, "text": s.text} for s in ledger.sources]
    # Approved sandbox tools (ATLAS-AGENT-DEV-001): run once on the pages just read, in the no-network tool
    # sandbox, never here. Each result is a block the research specialists may cite as X1, X2...
    sandboxed = run_sandbox_tools(policy.tools, [{"id": s.id, "text": s.text} for s in ledger.sources], policy.commerce, events)
    if hasattr(transport, "tool_results"):
        transport.tool_results = sandboxed
    else:
        sandboxed = []
    x_ids = [t["id"] for t in sandboxed]
    # The agentic standard for research (Khaneil 2026-12-22): the scout and the analyst search Google
    # through the site, read the results and decide what to search next before answering.
    from .llm import Investigation
    invs: dict[str, Investigation] = {}
    if "web_search" in policy.tools:
        def web(key: str) -> list[dict]:
            return [o for o in invs[key].signed if o.get("kind") == "web_search"] if key in invs else []

        def blocks(key: str) -> list[str]:
            """Evidence ids in the order the site numbered this task's data blocks C1..: the pages, then the
            shop sales counts when the site read them, then the sandbox tool results (X ids), then this task's
            searches (W ids run across the job)."""
            shop = any(t.get("tool") == "n8n.shop_sales" and t.get("state") == "read" for ev in events if ev.get("event") == "model.call" and ev.get("task") == key for t in ev.get("tools") or [])
            before = sum(len(web(k)) for k in pi.ORDER[: pi.ORDER.index(key)])
            return [s.id for s in ledger.sources] + (["T1"] if shop else []) + x_ids + [f"W{before + j}" for j in range(1, len(web(key)) + 1)]

        def map_ids(value: Any, ids: list[str]) -> Any:
            if isinstance(value, dict):
                return {k: map_ids(v, ids) for k, v in value.items()}
            if isinstance(value, list):
                return [map_ids(v, ids) for v in value]
            if isinstance(value, str) and len(value) <= 4 and value[:1] == "C" and value[1:].isdigit() and 1 <= int(value[1:]) <= len(ids):
                return ids[int(value[1:]) - 1]
            return value

        checks_for = {"niche_scout": lambda v, ids: check_niche(v, ids, policy.commerce), "market_analysis": lambda v, ids: check_market(v, ids)}
        for key, steps in pi.SEARCH_STEPS.items():
            invs[key] = Investigation(tools=frozenset({"web_search"}), max_steps=steps, check=checks_for[key], first_call=pi.SEARCH_FIRST_CALL[key], send_steps=False,
                                      cite=lambda v, inv, key=key: map_ids(v, blocks(key)), ids=lambda inv, key=key: set(blocks(key)))
    llm = AtlasLLM(transport=transport, guard=guard, task_schemas=pi.SCHEMAS, events=events, sources=sources, prior_for=prior_for, agentic=invs)
    crew = pi.build(spec, llm, policy, str(job.get("objective", ""))[:2000], ledger.block(policy.max_context_chars))
    stop: str | None = None
    try:
        guard.check()
        crew.kickoff()
    except GuardStop as e:
        stop = f"{e.kind}: {e}"
    except TransportRefused as e:
        stop = f"refused: {e}"
    except Exception as e:  # noqa: BLE001 - CrewAI wraps errors raised inside the LLM
        stop = f"error: {type(e).__name__}: {str(e)[:300]}"
    halted = [ev for ev in events if ev["event"] == "model.stop"]
    if halted:
        stop = f"{halted[-1]['kind']}: {halted[-1]['reason']}"

    outputs: dict[str, dict | None] = {}
    for t in crew.tasks:
        raw = getattr(t.output, "raw", None) if t.output else None
        outputs[t.name] = pi.parse(raw) if raw else None
    tool_uses = [{"task": ev["task"], **t} for ev in events if ev.get("event") == "model.call" for t in ev.get("tools") or []]
    # T1 is citable only when the site attached the shop sales tool's answer to a call that made it; W ids
    # only for searches the site ran and signed.
    web = [o for k in pi.ORDER if k in invs for o in invs[k].signed if o.get("kind") == "web_search"]
    ids = ledger.ids() | ({"T1"} if any(t.get("tool") != "serper.web_search" and t.get("state") == "read" for t in tool_uses) else set()) | {f"W{i}" for i in range(1, len(web) + 1)} | set(x_ids)
    checks: dict[str, list[str]] = {}
    niche, market = outputs.get("niche_scout"), outputs.get("market_analysis")
    no_go = (market or {}).get("decision") == "no_go"
    validators = {
        "niche_scout": lambda v: check_niche(v, ids, policy.commerce),
        "market_analysis": lambda v: check_market(v, ids),
        "brand_strategy": check_brand,
        "visual_identity": check_visual,
        "copy_seo": lambda v: check_copy(v, policy.commerce),
        "launch_plan": check_launch_plan,
    }
    ran: list[str] = []
    for k in pi.ORDER:
        if k in pi.GATED and no_go:
            continue
        called = any(ev.get("event") == "model.call" and ev.get("task") == k for ev in events)
        if outputs.get(k) is not None:
            checks[k] = validators[k](outputs[k])
            ran.append(k)
        elif called and not stop:
            checks[k] = ["no JSON answer"]
    if niche and market and niche.get("chosen_niche") and market.get("niche") and str(market["niche"]).strip().lower() != str(niche["chosen_niche"]).strip().lower():
        checks.setdefault("market_analysis", []).append("market_analysis: researched a different niche than the scout chose")
    stale = ledger.stale(policy.commerce.freshness_days)
    if stale:
        checks.setdefault("freshness", []).append(f"{', '.join(stale)} older than {policy.commerce.freshness_days} days")

    failed = [f"{k}: {p}" for k, ps in checks.items() for p in ps]
    expected = [k for k in pi.ORDER if not (k in pi.GATED and no_go)]
    complete = not stop and all(k in ran for k in expected)
    status = "completed" if complete and not failed else "failed"
    simulated = any(e.get("simulated") for e in events if e["event"] == "model.call")
    summary = _summary(status, stop, niche or {}, market or {}, outputs.get("launch_plan") or {}, failed, simulated, no_go)
    headline = f"Chosen niche: {(niche or {}).get('chosen_niche')} ({(market or {}).get('decision')}, confidence {(market or {}).get('confidence')})"
    # The first five findings become unverified knowledge in Atlas memory when a live mission completes
    # (src/missions/knowledge.ts), so they carry what a later mission should know, with the evidence ids.
    learned = [headline]
    if market:
        pv = market.get("problem_validation") or {}
        learned.append(f"Customer problem {pv.get('status')}; still missing: {'; '.join(map(str, pv.get('missing') or [])) or 'nothing listed'}")
        gaps = [f"{g.get('gap')} ({', '.join(g.get('evidence') or [])})" for g in market.get("positioning_gaps") or [] if isinstance(g, dict)]
        if gaps:
            learned.append("Positioning gaps: " + "; ".join(gaps[:3]))
    brand = outputs.get("brand_strategy") or {}
    if brand.get("positioning_statement"):
        learned.append(f"Proposed positioning (not checked with buyers): {brand['positioning_statement']}")
    plan = outputs.get("launch_plan") or {}
    if plan.get("approvals_needed"):
        learned.append("Approvals the launch would need: " + "; ".join(map(str, plan["approvals_needed"][:6])))
    result = {
        "status": status,
        "summary": summary,
        "findings": (failed or learned)[:20],
        "report_markdown": _markdown(job, outputs, ledger, checks, simulated, no_go, [t for t in tool_uses if t.get("tool") != "serper.web_search"], web, sandboxed) if niche else "",
        "execution": {
            "runtime": RUNTIME_VERSION, "crewai": CREWAI_VERSION, "work": WORK, "job_id": job["job_id"], "mission_id": job["mission_id"],
            "agent_id": job["agent_id"], "correlation_id": job["correlation_id"], "idempotency_key": key, "n8n_execution_id": job.get("n8n_execution_id"),
            "crew": {"lead": job["agent_id"], "process": "sequential", "specialists": [{"key": sp["key"], "role": sp["role"], "reads": sp["reads"]} for sp in pi.SPECIALISTS],
                     "ran": ran, "skipped": [k for k in pi.GATED if no_go]},
            "task_calls": {ev["task"]: ev["call"] for ev in events if ev.get("event") == "model.call"},
            "tools": tool_uses,
            "policy": policy.to_dict(), "policy_notes": notes, "stop": stop, "duration_s": guard.elapsed_s(),
            "usage": vars(guard.usage), "events": events, "sources": [s.record() for s in ledger.sources], "refused_sources": ledger.refused,
            "checks": checks, "simulated": simulated, "launch_skipped": no_go, "web_searches": [o.get("label") for o in web],
            "sandbox_tools": [{k: t[k] for k in ("id", "tool", "version", "sha256")} | {"prices": (t["output"].get("summary") or {}).get("count")} for t in sandboxed],
        },
    }
    _done[key] = result
    return result


def _run_ops(job: dict[str, Any], *, transport: Transport, cancelled: Callable[[], str | None] | None, clock: Callable[[], float]) -> dict[str, Any]:
    """Andre + Connor operations crew. No sources: the site attaches Atlas's record counts to each call."""
    key = job["idempotency_key"]
    notes: list[str] = []
    events: list[dict[str, Any]] = []
    try:
        from .crews.ops_health import LEAD, MEMBERS  # noqa: F401 - names only; CrewAI is imported below
    except ImportError as e:
        return _fail(job, f"The operations crew can't load: {e}", notes)
    if job["agent_id"] != LEAD:
        return _fail(job, f"The operations crew is led by {LEAD}, not {job['agent_id']}.", notes)
    try:
        policy = from_envelope(job.get("limits"), notes)
        profiles = job.get("profiles") or {}
        specs = {m: build_spec(profiles.get(m) or {}, m) for m in MEMBERS}
    except (PolicyError, ProfileError) as e:
        return _fail(job, str(e), notes)

    from .crews import ops_health as oh
    from .crews.product_intelligence import parse
    from .llm import AtlasLLM

    def prior_for(task: Any) -> dict[str, Any]:
        out = {}
        ctx = getattr(task, "context", None)
        for t in ctx if isinstance(ctx, list) else []:
            raw = getattr(getattr(t, "output", None), "raw", None)
            parsed = parse(raw) if raw else None
            if parsed is not None:
                out[t.name] = parsed
        return out

    guard = Guard(policy, clock=clock, cancelled=cancelled)
    from .llm import Investigation
    inv = Investigation(tools=frozenset(oh.TOOLS) & policy.tools, max_steps=oh.MAX_STEPS, check=check_ops_review)
    if not inv.tools:
        return _fail(job, "The operations crew needs Andre's read-only Atlas tools in its limits.", notes)
    llm = AtlasLLM(transport=transport, guard=guard, task_schemas=oh.SCHEMAS, events=events, sources=[], prior_for=prior_for, agentic={"ops_review": inv})
    crew = oh.build(specs, llm, policy, str(job.get("objective", ""))[:2000])
    stop: str | None = None
    try:
        guard.check()
        crew.kickoff()
    except GuardStop as e:
        stop = f"{e.kind}: {e}"
    except TransportRefused as e:
        stop = f"refused: {e}"
    except Exception as e:  # noqa: BLE001 - CrewAI wraps errors raised inside the LLM
        stop = f"error: {type(e).__name__}: {str(e)[:300]}"
    halted = [ev for ev in events if ev["event"] == "model.stop"]
    if halted:
        stop = f"{halted[-1]['kind']}: {halted[-1]['reason']}"

    outputs: dict[str, dict | None] = {}
    for t in crew.tasks:
        raw = getattr(t.output, "raw", None) if t.output else None
        outputs[t.name] = parse(raw) if raw else None
    ids = {"C1"}  # Connor's block: the site's record counts; earlier answers are context, not evidence
    step_ids = {f"S{i}" for i in range(1, len(inv.steps) + 1)}  # Andre's: the tools he read, in order
    checks: dict[str, list[str]] = {}
    review, sec, plan = outputs.get("ops_review"), outputs.get("security_review"), outputs.get("action_plan")
    fids = {str(f.get("id")) for f in (review or {}).get("findings") or [] if isinstance(f, dict)}
    for name, value, check in (("ops_review", review, lambda v: check_ops_review(v, step_ids)),
                               ("security_review", sec, lambda v: check_security_review(v, fids, ids)),
                               ("action_plan", plan, lambda v: check_action_plan(v, fids, MEMBERS))):
        if value is not None:
            checks[name] = check(value)
        elif not stop:
            checks[name] = ["no JSON answer"]
    failed = [f"{k}: {p}" for k, ps in checks.items() for p in ps]
    complete = not stop and all(k in checks for k in oh.SCHEMAS)
    status = "completed" if complete and not failed else "failed"
    simulated = any(e.get("simulated") for e in events if e["event"] == "model.call")
    tag = "SHADOW RUN (scripted answers, no model, not a review). " if simulated else ""
    if stop:
        summary = f"{tag}Stopped before the crew finished: {stop}"
    elif failed:
        summary = f"{tag}The crew finished but {len(failed)} check(s) failed, so nothing is offered as a result."
    else:
        actions = [a for a in (plan or {}).get("actions") or [] if isinstance(a, dict)]
        first = next((a for a in sorted(actions, key=lambda a: a.get("order") or 99)), None)
        # Atlas's rules check (src/accountability/verification.ts) reads this summary: counts say where they
        # come from, the crew states its confidence (a model reading Atlas's records, checks passed: medium),
        # and it ends in a recommendation.
        summary = (
            f"{tag}Atlas is {review.get('overall')}: {len(fids)} finding(s), {len((sec or {}).get('risks') or [])} security risk(s), {len(actions)} action(s) for Khaneil "
            f"[verified: counted from the crew's answers, which passed their checks]. Nothing was changed. "
            f"Confidence: medium (a Claude crew reading Atlas's own records; every check passed). "
            + (f"Recommendation: start with action {first.get('order')}: {str(first.get('action'))[:200]}" if first else "Recommendation: no action needed.")
        )
    callers = [ev.get("task") for ev in events if ev["event"] == "model.call"]
    lines = [f"# Operation Crew Health: {job.get('mission_code', job['mission_id'])}", ""]
    if simulated:
        lines += ["> **Shadow run.** Answers were scripted test data, not a review.", ""]
    lines += [f"Crew: Andre Thompson (`{LEAD}`, lead) and Connor Walsh (`{oh.SECURITY}`, security). Correlation `{job['correlation_id']}`. Advice for Khaneil; nothing was changed.", ""]
    for k, title in (("action_plan", "Action plan"), ("ops_review", "Operations review (Andre)"), ("security_review", "Security review (Connor)")):
        if outputs.get(k):
            lines += [f"## {title}", "", "```json", json.dumps(outputs[k], indent=2)[:12000], "```", ""]
    lines += ["## How Andre investigated", ""]
    lines += [f"{i}. {ev.get('action')}: {ev.get('thought', '')}" for i, ev in enumerate([ev for ev in events if ev["event"] == "model.call" and ev.get("task") == "ops_review"], 1)] or ["(no steps)"]
    lines += [f"- Check before answering: {'; '.join(ev['problems'])}{' (one retry given)' if ev.get('retry') else ''}" for ev in events if ev["event"] == "agent.check"]
    lines += ["", "## Evidence", ""]
    lines += [f"S{i}: tool {t}, read by the site at step {i} (counts and states only)." for i, t in enumerate(inv.steps, 1)]
    lines += ["C1 (Connor's review): Atlas's record counts and states, computed by the site on each call (never sent to this runtime).", "", "## Checks", ""]
    lines += [f"- {k}: {'passed' if not ps else '; '.join(ps)}" for k, ps in checks.items()]
    result = {
        "status": status,
        "summary": summary,
        "findings": (failed or [f"{a.get('order')}. {a.get('action')}{' (needs approval)' if a.get('needs_approval') else ''}" for a in (plan or {}).get("actions") or [] if isinstance(a, dict)])[:20],
        "report_markdown": "\n".join(lines) if review else "",
        "execution": {
            "runtime": RUNTIME_VERSION, "crewai": CREWAI_VERSION, "work": OPS_WORK, "job_id": job["job_id"], "mission_id": job["mission_id"],
            "agent_id": job["agent_id"], "crew": list(MEMBERS), "correlation_id": job["correlation_id"], "idempotency_key": key,
            "n8n_execution_id": job.get("n8n_execution_id"), "policy": policy.to_dict(), "policy_notes": notes, "stop": stop,
            "duration_s": guard.elapsed_s(), "usage": vars(guard.usage), "events": events, "task_calls": callers, "sources": [], "refused_sources": [],
            "checks": checks, "simulated": simulated, "investigation": {"steps": list(inv.steps), "calls": inv.calls, "retried": inv.retried},
        },
    }
    _done[key] = result
    return result


def _summary(status: str, stop: str | None, niche: dict, market: dict, plan: dict, failed: list[str], simulated: bool, no_go: bool) -> str:
    tag = "SHADOW RUN (scripted answers, no model, not research). " if simulated else ""
    if stop:
        return f"{tag}Stopped before the crew finished: {stop}"
    if failed:
        return f"{tag}The crew finished but {len(failed)} check(s) failed, so nothing is offered as a result."
    pv = (market.get("problem_validation") or {}).get("status")
    if no_go:
        return f"{tag}{niche.get('chosen_niche')}: no_go (confidence {market.get('confidence')}). Customer problem {pv}. The brand, visual, copy and launch specialists did not run."
    store = (plan.get("cover") or {}).get("store_name")
    return (f"{tag}{niche.get('chosen_niche')}: {market.get('decision')} (confidence {market.get('confidence')}). Customer problem {pv}. "
            f"Six specialists delivered a product and launch plan{f' for {store}' if store else ''} for Khaneil's approval; nothing was published, priced or sent.")


def _md_value(v: Any, depth: int = 0) -> list[str]:
    pad = "  " * depth
    if isinstance(v, dict):
        out = []
        for k, x in v.items():
            if isinstance(x, (dict, list)):
                out += [f"{pad}- **{k.replace('_', ' ')}**"] + _md_value(x, depth + 1)
            else:
                out.append(f"{pad}- **{k.replace('_', ' ')}**: {x}")
        return out
    if isinstance(v, list):
        out = []
        for x in v:
            out += _md_value(x, depth) if isinstance(x, (dict, list)) else [f"{pad}- {x}"]
        return out
    return [f"{pad}{v}"]


def _markdown(job: dict, outputs: dict, ledger: Ledger, checks: dict, simulated: bool, no_go: bool, tools: list[dict] | None = None, web: list[dict] | None = None, sandboxed: list[dict] | None = None) -> str:
    """The brand guide (the original crew's brand_guide.md), assembled by code from the six answers."""
    from .crews import product_intelligence as pi

    lines = [f"# Operation Product Intelligence: {job.get('mission_code', job['mission_id'])}", ""]
    if simulated:
        lines += ["> **Shadow run.** Answers were scripted test data, not research. Use it to check the runtime, never as a product decision.", ""]
    lines += [f"Lead: Leila Haddad (`{job['agent_id']}`), with her six crew specialists · Correlation `{job['correlation_id']}` · Advice for Khaneil, not a decision.", ""]
    cover = (outputs.get("launch_plan") or {}).get("cover")
    if cover:
        lines += ["## Cover", ""] + _md_value(cover) + [""]
    for sp in pi.SPECIALISTS:
        k = sp["key"]
        lines += [f"## {sp['role']}", ""]
        if k in pi.GATED and no_go:
            lines += ["Did not run: the market analysis is a no-go.", ""]
        elif outputs.get(k):
            lines += _md_value(outputs[k])[:400] + [""]
        else:
            lines += ["No answer.", ""]
    lines += ["## Evidence", "", "| Id | Source | Read at | SHA-256 |", "|---|---|---|---|"]
    lines += [f"| {s.id} | {s.url} | {s.fetched_at} | `{s.sha256[:12]}` |" for s in ledger.sources]
    if web:
        lines += ["", "## Web searches (Serper, run by the Atlas site)", "", "| Id | Search | Results |", "|---|---|---|"]
        lines += [f"| W{i} | {str(o.get('label', '')).replace('|', '/')} | {len(str(o.get('text', '')).splitlines())} lines |" for i, o in enumerate(web, 1)]
    if tools:
        lines += ["", "## n8n tools", "", "| Task | Tool | n8n workflow | State |", "|---|---|---|---|"]
        lines += [f"| {t.get('task')} | {t.get('tool')} (T1) | {t.get('workflow')} | {t.get('state')}{': ' + str(t.get('reason')) if t.get('reason') else ''} |" for t in tools]
    if sandboxed:
        lines += ["", "## Sandbox tools (approved code, no network)", "", "| Id | Tool | Version | SHA-256 | Prices found |", "|---|---|---|---|---|"]
        lines += [f"| {t['id']} | {t['tool']} | {t['version']} | `{t['sha256'][:12]}` | {(t['output'].get('summary') or {}).get('count', '?')} |" for t in sandboxed]
    lines += ["", "## Checks", ""]
    lines += [f"- {k}: {'passed' if not ps else '; '.join(ps)}" for k, ps in checks.items()]
    return "\n".join(lines)


def _fail(job: dict, reason: str, notes: list[str], events: list | None = None, guard: Guard | None = None, ledger: Ledger | None = None) -> dict[str, Any]:
    return {
        "status": "failed", "summary": reason, "findings": [reason], "report_markdown": "",
        "execution": {"runtime": RUNTIME_VERSION, "work": job.get("work"), "job_id": job.get("job_id"), "mission_id": job.get("mission_id"), "agent_id": job.get("agent_id"),
                      "correlation_id": job.get("correlation_id"), "idempotency_key": job.get("idempotency_key"), "stop": reason, "policy_notes": notes,
                      "events": events or [], "usage": vars(guard.usage) if guard else {"calls": 0}, "sources": [s.record() for s in ledger.sources] if ledger else []},
    }


MAX_PAGE_BYTES = 1_000_000


def _host(url: str) -> str:
    from urllib.parse import urlparse

    return (urlparse(str(url)).hostname or str(url))[:100]


def why_unreadable(e: BaseException) -> str:
    """A short, safe reason a page couldn't be read: the HTTP status, or the kind of network error. Never the page body."""
    import urllib.error

    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    if isinstance(e, urllib.error.URLError):
        return f"network error ({type(e.reason).__name__})"[:80]
    return type(e).__name__[:80]


def fetch_public(url: str) -> str:
    """GET one public page. No cookies, no auth, 20 s, 1 MB. Only called for URLs the ledger allowed."""
    import urllib.request

    req = urllib.request.Request(url, headers={"user-agent": "AtlasCrewRuntime/1 (research; public pages only)", "accept": "text/html,text/plain"})
    with urllib.request.urlopen(req, timeout=20) as res:  # noqa: S310 - https and allowed hosts only (Ledger)
        if not res.geturl().startswith("https://"):
            raise EvidenceError("The page redirected off https.")
        return res.read(MAX_PAGE_BYTES).decode("utf-8", "replace")


def worker_job(claimed: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
    """The runtime job from the worker's claim (envelope without nonce) and the site's context answer."""
    e = claimed.get("envelope") or {}
    return {
        "job_id": claimed.get("job_id"), "work": claimed.get("work"), "mission_id": e.get("mission_id"), "mission_code": e.get("mission_code"),
        "agent_id": claimed.get("agent_id"), "correlation_id": e.get("correlation_id"), "idempotency_key": e.get("idempotency_key"),
        "objective": e.get("objective", ""), "flags": context.get("flags") or {}, "profile": context.get("profile"), "limits": context.get("limits"),
        "allowed_hosts": context.get("allowed_hosts") or [], "sources": context.get("sources") or [], "profiles": context.get("profiles") or {},
    }


def main(argv: list[str] | None = None) -> int:
    """python -m atlas_crew.runner --shadow < job.json   (shadow: scripted answers from the job, no network).
    python -m atlas_crew.runner --worker < {"job": claimed, "context": ctx}   (Oracle worker; Atlas's gateway)."""
    import argparse
    import signal
    import sys

    from .transport import GatewayTransport, ScriptedTransport

    ap = argparse.ArgumentParser()
    ap.add_argument("--shadow", action="store_true", help="replay job.shadow.answers and job.shadow.pages; no network, no model")
    ap.add_argument("--worker", action="store_true", help="run a claimed job from the Oracle worker (stdin: {job, context})")
    ap.add_argument("--profile", help="professional profile JSON from Atlas (fixtures/leila-profile.json)")
    a = ap.parse_args(argv)
    job = json.load(sys.stdin)
    if a.profile:
        with open(a.profile) as f:
            job["profile"] = json.load(f)
    if a.worker:
        stopped: list[str] = []
        signal.signal(signal.SIGTERM, lambda *_: stopped.append("the worker is stopping"))
        claimed, ctx = job.get("job") or {}, job.get("context") or {}
        try:
            transport = GatewayTransport(os.environ.get("ATLAS_SITE_URL", ""), os.environ.get("ATLAS_RUNTIME_TOKEN", "").strip(), os.environ.get("ATLAS_WORKER_ID", ""), str(claimed.get("job_id", "")), live=True)
        except ValueError as e:
            print(json.dumps(_fail(worker_job(claimed, ctx), str(e), [])))
            return 1
        res = run_job(worker_job(claimed, ctx), transport=transport, fetcher=fetch_public, cancelled=lambda: stopped[0] if stopped else None)
        print(json.dumps(res))
        return 0 if res["status"] == "completed" else 1
    if not a.shadow:
        print(json.dumps({"status": "failed", "summary": "Say --shadow (scripted, no model) or --worker (a claimed job from the Oracle worker)."}))
        return 2
    shadow = job.get("shadow") or {}
    pages = shadow.get("pages") or {}
    # Scripted answers reach no provider, so a shadow run doesn't wait out the minute rate limit.
    res = run_job(job, transport=ScriptedTransport(shadow.get("answers") or {}), fetcher=lambda u: pages[u], require_switch=False, sleep=lambda s: None)
    print(json.dumps(res, indent=2))
    return 0 if res["status"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
