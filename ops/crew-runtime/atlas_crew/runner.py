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
from .guard import Guard, GuardStop
from .policy import PolicyError, from_envelope
from .profiles import ProfileError, build as build_spec
from .transport import Transport, TransportRefused
from .validate import check_brief, check_launch, check_research

WORK = "research.product_intelligence"
REQUIRED = ("job_id", "mission_id", "agent_id", "correlation_id", "idempotency_key")
_done: dict[str, dict[str, Any]] = {}  # idempotency_key -> result, for this process's lifetime


def kill_switch() -> str | None:
    """Per-runtime switch on the worker host: ATLAS_CREW_RUNTIME must be "on" for any job to start."""
    return None if os.environ.get("ATLAS_CREW_RUNTIME", "").strip().lower() == "on" else "ATLAS_CREW_RUNTIME is not on for this worker."


def run_job(job: dict[str, Any], *, transport: Transport, fetcher: Callable[[str], str], cancelled: Callable[[], str | None] | None = None,
            clock: Callable[[], float] = time.monotonic, now: Callable[[], datetime] = lambda: datetime.now(timezone.utc), require_switch: bool = True) -> dict[str, Any]:
    missing = [k for k in REQUIRED if not job.get(k)]
    if missing:
        return _fail(job, f"The job is missing {', '.join(missing)}.", [])
    key = job["idempotency_key"]
    if key in _done:
        return {**_done[key], "replayed": True}
    if require_switch and (why := kill_switch()):
        return _fail(job, why, [])
    if job.get("work") != WORK:
        return _fail(job, f"This runtime runs {WORK}, not {job.get('work')}.", [])
    agent_flags = job.get("flags") or {}
    if agent_flags.get("crew_runtime") is not True:
        return _fail(job, "Atlas hasn't switched the CrewAI runtime on for this agent and mission.", [])

    notes: list[str] = []
    events: list[dict[str, Any]] = []
    try:
        policy = from_envelope(job.get("limits"), notes)
        spec = build_spec(job.get("profile") or {}, job["agent_id"])
    except (PolicyError, ProfileError) as e:
        return _fail(job, str(e), notes)

    guard = Guard(policy, clock=clock, cancelled=cancelled)
    ledger = Ledger(job.get("allowed_hosts") or [], fetcher, now=now)
    for url in (job.get("sources") or [])[:8]:
        try:
            s = ledger.read(url)
            events.append({"event": "evidence.read", "id": s.id, "url": s.url, "chars": s.chars, "flagged_injection": s.flagged_injection})
        except EvidenceError as e:
            events.append({"event": "evidence.refused", "url": str(url)[:300], "reason": str(e)})
        except Exception as e:  # noqa: BLE001 - a page that can't be read is just missing evidence
            events.append({"event": "evidence.unreachable", "url": str(url)[:300], "reason": type(e).__name__})
    if not ledger.sources:
        return _fail(job, "No source could be read, so there is no evidence to research from. Nothing was sent to a model.", notes, events=events, guard=guard, ledger=ledger)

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
    llm = AtlasLLM(transport=transport, guard=guard, task_schemas=pi.SCHEMAS, events=events, sources=sources, prior_for=prior_for)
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
    ids = ledger.ids()
    checks: dict[str, list[str]] = {}
    if outputs.get("market_research") is not None:
        checks["market_research"] = check_research(outputs["market_research"], ids, policy.commerce)
    elif not stop:
        checks["market_research"] = ["no JSON answer"]
    if outputs.get("product_brief") is not None:
        names = {c.get("name") for c in (outputs.get("market_research") or {}).get("candidates") or [] if isinstance(c, dict)}
        checks["product_brief"] = check_brief(outputs["product_brief"], ids, names)
    elif not stop and outputs.get("market_research") is not None:
        checks["product_brief"] = ["no JSON answer"]
    brief = outputs.get("product_brief") or {}
    launch_skipped = brief.get("decision") == "no_go"
    if outputs.get("launch_kit") is not None and not launch_skipped:
        checks["launch_kit"] = check_launch(outputs["launch_kit"], policy.commerce)
    stale = ledger.stale(policy.commerce.freshness_days)
    if stale:
        checks.setdefault("freshness", []).append(f"{', '.join(stale)} older than {policy.commerce.freshness_days} days")

    failed = [f"{k}: {p}" for k, ps in checks.items() for p in ps]
    complete = not stop and "product_brief" in checks and (launch_skipped or "launch_kit" in checks)
    status = "completed" if complete and not failed else "failed"
    simulated = any(e.get("simulated") for e in events if e["event"] == "model.call")
    summary = _summary(status, stop, brief, failed, simulated, launch_skipped)
    result = {
        "status": status,
        "summary": summary,
        "findings": (failed or [f"Recommendation: {brief.get('recommendation')} ({brief.get('decision')}, confidence {brief.get('confidence')})"])[:20],
        "report_markdown": _markdown(job, outputs, ledger, checks, simulated, launch_skipped) if outputs.get("market_research") else "",
        "execution": {
            "runtime": RUNTIME_VERSION, "crewai": CREWAI_VERSION, "work": WORK, "job_id": job["job_id"], "mission_id": job["mission_id"],
            "agent_id": job["agent_id"], "correlation_id": job["correlation_id"], "idempotency_key": key, "n8n_execution_id": job.get("n8n_execution_id"),
            "policy": policy.to_dict(), "policy_notes": notes, "stop": stop, "duration_s": guard.elapsed_s(),
            "usage": vars(guard.usage), "events": events, "sources": [s.record() for s in ledger.sources], "refused_sources": ledger.refused,
            "checks": checks, "simulated": simulated, "launch_skipped": launch_skipped,
        },
    }
    _done[key] = result
    return result


def _summary(status: str, stop: str | None, brief: dict, failed: list[str], simulated: bool, skipped: bool) -> str:
    tag = "SHADOW RUN (scripted answers, no model, not research). " if simulated else ""
    if stop:
        return f"{tag}Stopped before the crew finished: {stop}"
    if failed:
        return f"{tag}The crew finished but {len(failed)} check(s) failed, so nothing is offered as a result."
    tail = " No launch kit: the brief is a no-go." if skipped else " Launch kit attached for Khaneil's approval; nothing was published, priced or sent."
    return f"{tag}{brief.get('recommendation')}: {brief.get('decision')} (confidence {brief.get('confidence')}). Customer problem {((brief.get('problem_validation') or {}).get('status'))}.{tail}"


def _markdown(job: dict, outputs: dict, ledger: Ledger, checks: dict, simulated: bool, skipped: bool) -> str:
    lines = [f"# Operation Product Intelligence: {job.get('mission_code', job['mission_id'])}", ""]
    if simulated:
        lines += ["> **Shadow run.** Answers were scripted test data, not research. Use it to check the runtime, never as a product decision.", ""]
    lines += [f"Agent: Leila Haddad (`{job['agent_id']}`) · Correlation `{job['correlation_id']}` · Advice for Khaneil, not a decision.", ""]
    for key, title in (("product_brief", "Brief"), ("market_research", "Research"), ("launch_kit", "Launch kit (approval needed)")):
        if key == "launch_kit" and skipped:
            lines += ["## Launch kit", "", "Not made: the brief is a no-go.", ""]
            continue
        if outputs.get(key):
            lines += [f"## {title}", "", "```json", json.dumps(outputs[key], indent=2)[:12000], "```", ""]
    lines += ["## Evidence", "", "| Id | Source | Read at | SHA-256 |", "|---|---|---|---|"]
    lines += [f"| {s.id} | {s.url} | {s.fetched_at} | `{s.sha256[:12]}` |" for s in ledger.sources]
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
        "allowed_hosts": context.get("allowed_hosts") or [], "sources": context.get("sources") or [],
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
    res = run_job(job, transport=ScriptedTransport(shadow.get("answers") or {}), fetcher=lambda u: pages[u], require_switch=False)
    print(json.dumps(res, indent=2))
    return 0 if res["status"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
