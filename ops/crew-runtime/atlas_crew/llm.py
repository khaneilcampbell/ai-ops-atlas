"""The only model CrewAI sees: a BaseLLM that asks the guard, then the Atlas transport.

CrewAI never gets a provider key or a LiteLLM model name, so it can't reach a provider on its own. Every
call is counted against the job's limits before it is made and priced after it returns.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Callable

from crewai.llms.base_llm import BaseLLM

from .guard import Guard
from .transport import Transport

# CrewAI's agent loop reads "Final Answer:". The transport returns only the answer, so it is wrapped here.
FINAL = "Thought: I have the evidence I need.\nFinal Answer: "


@dataclass
class Investigation:
    """An agentic task (the agentic standard, Khaneil 2026-12-22): the agent picks one read-only tool per
    step, sees what the site read, and decides what next, until it gives its answer or runs out of steps.
    `check` reviews the answer in code; a weak answer gets one retry with a fixed note the site words."""
    tools: frozenset[str]
    max_steps: int
    check: Callable[[dict, set[str]], list[str]]
    first_call: int = 1                 # the site's number for this task's first call
    send_steps: bool = True             # Andre's record tools: the site re-reads the tools named
    cite: Callable[[Any, "Investigation"], Any] | None = None   # the answer's C ids -> evidence ids
    ids: Callable[["Investigation"], set[str]] | None = None    # the evidence ids the answer may cite
    steps: list[str] = field(default_factory=list)
    queries: list[str] = field(default_factory=list)
    signed: list[dict] = field(default_factory=list)   # web search: signed results the site returned
    calls: int = 0
    retried: bool = False
    feedback: list[str] = field(default_factory=list)
    observations: dict[str, str] = field(default_factory=dict)


def _cites_to_steps(value: Any, n: int) -> Any:
    """The site numbers an investigation's blocks C1.. in the order the tools were read; S<i> = step i."""
    if isinstance(value, dict):
        return {k: _cites_to_steps(v, n) for k, v in value.items()}
    if isinstance(value, list):
        return [_cites_to_steps(v, n) for v in value]
    if isinstance(value, str) and re.fullmatch(r"C\d{1,2}", value) and 1 <= int(value[1:]) <= n:
        return "S" + value[1:]
    return value


def _feedback_codes(problems: list[str], read_any: bool) -> list[str]:
    if not read_any:
        return ["no_tools"]
    codes = []
    if any(".evidence" in p for p in problems):
        codes.append("evidence")
    if any("findings" in p and ".evidence" not in p for p in problems):
        codes.append("findings")
    return (codes or ["shape"])[:2]


def _flatten(messages: Any) -> tuple[str, str]:
    if isinstance(messages, str):
        return "", messages
    system, rest = [], []
    for m in messages or []:
        content = m.get("content", "") if isinstance(m, dict) else str(m)
        if isinstance(content, list):
            content = " ".join(part.get("text", "") for part in content if isinstance(part, dict))
        (system if isinstance(m, dict) and m.get("role") == "system" else rest).append(str(content))
    return "\n\n".join(system), "\n\n".join(rest)


class AtlasLLM(BaseLLM):
    """Routes CrewAI's calls through `transport`, inside `guard`'s limits."""

    model_config = {"arbitrary_types_allowed": True}

    def __init__(self, *, transport: Transport, guard: Guard, task_schemas: dict[str, str], events: list[dict], sources: list[dict[str, str]] | None = None, prior_for: Any = None, agentic: dict[str, Investigation] | None = None, **kw: Any):
        super().__init__(model="atlas-gateway", provider="atlas", **kw)
        object.__setattr__(self, "_transport", transport)
        object.__setattr__(self, "_guard", guard)
        object.__setattr__(self, "_schemas", task_schemas)
        object.__setattr__(self, "_events", events)
        object.__setattr__(self, "_sources", sources or [])
        object.__setattr__(self, "_prior_for", prior_for or (lambda task: {}))
        object.__setattr__(self, "_agentic", agentic or {})

    def observation(self, task_key: str, tool: str) -> str:
        """What a CrewAI tool returns: the counts the site read for this step (crews/ops_health.py)."""
        inv = self._agentic.get(task_key)
        return (inv.observations.get(tool) if inv else None) or "The site returned no counts for this tool."

    def call(self, messages: Any, tools: Any = None, callbacks: Any = None, available_functions: Any = None, from_task: Any = None, from_agent: Any = None, response_model: Any = None) -> str:
        task_key = getattr(from_task, "name", None) or "unknown"
        schema = self._schemas.get(task_key)
        if not schema:
            raise RuntimeError(f"Task {task_key} has no answer shape on record, so no call was made.")
        if task_key in self._agentic:
            return self._step(task_key, schema, messages, from_task)
        try:
            n = self._guard.before_call()
            system, prompt = _flatten(messages)
            answer = self._transport.infer(call=n, task_key=task_key, schema=schema, system=system, prompt=prompt, sources=self._sources, prior=self._prior_for(from_task))
            self._guard.after_call(answer.model, answer.input_tokens, answer.output_tokens, answer.cost_usd)
        except Exception as e:
            # CrewAI wraps errors raised here, so the runner reads the real reason from this event.
            self._events.append({"event": "model.stop", "task": task_key, "kind": getattr(e, "kind", "refused" if type(e).__name__ == "TransportRefused" else "error"), "reason": str(e)[:500]})
            raise
        self._events.append({"event": "model.call", "call": n, "task": task_key, "schema": schema, "model": answer.model, "input_tokens": answer.input_tokens,
                             "output_tokens": answer.output_tokens, "cost_usd": answer.cost_usd, "simulated": answer.simulated, "ref": answer.provider_ref,
                             "tools": answer.tools or []})
        text = answer.text.strip()
        try:
            json.loads(text)
        except ValueError:
            pass  # the task's validator reports it; the runtime doesn't repair answers
        return FINAL + text

    def supports_function_calling(self) -> bool:
        return False

    def supports_stop_words(self) -> bool:
        return False

    def get_context_window_size(self) -> int:
        return 32_000

    def _step(self, task_key: str, schema: str, messages: Any, from_task: Any) -> str:
        """One turn of an investigation, as CrewAI ReAct text: an Action for a tool, or the Final Answer."""
        inv: Investigation = self._agentic[task_key]
        while True:
            if inv.calls >= inv.max_steps:
                reason = f"{task_key} used all {inv.max_steps} steps without an answer that passed its checks."
                self._events.append({"event": "model.stop", "task": task_key, "kind": "steps", "reason": reason})
                raise RuntimeError(reason)
            try:
                self._guard.before_call()
                inv.calls += 1
                system, prompt = _flatten(messages)
                answer = self._transport.infer(call=inv.first_call + inv.calls - 1, task_key=task_key, schema=schema, system=system, prompt=prompt, sources=self._sources if not inv.send_steps else [],
                                               prior=self._prior_for(from_task), steps=list(inv.steps) if inv.send_steps else None, feedback=list(inv.feedback) if inv.send_steps else None,
                                               observations=None if inv.send_steps else list(inv.signed))
                self._guard.after_call(answer.model, answer.input_tokens, answer.output_tokens, answer.cost_usd)
            except Exception as e:
                self._events.append({"event": "model.stop", "task": task_key, "kind": getattr(e, "kind", "refused" if type(e).__name__ == "TransportRefused" else "error"), "reason": str(e)[:500]})
                raise
            try:
                step = json.loads(answer.text)
            except ValueError:
                step = {}
            action = step.get("action") if isinstance(step, dict) else None
            self._events.append({"event": "model.call", "call": inv.calls, "task": task_key, "schema": schema, "model": answer.model, "input_tokens": answer.input_tokens,
                                 "output_tokens": answer.output_tokens, "cost_usd": answer.cost_usd, "simulated": answer.simulated, "ref": answer.provider_ref,
                                 "step": inv.calls, "action": action, "thought": str(step.get("thought", ""))[:300] if isinstance(step, dict) else "",
                                 "query": str(step.get("query", ""))[:200] if isinstance(step, dict) and action == "web_search" else None, "tools": answer.tools or []})
            inv.feedback = []
            for o in answer.signed or []:
                if isinstance(o, dict) and o not in inv.signed:
                    inv.signed.append(o)
            if action in inv.tools:
                inv.steps.append(action)
                inv.observations[action] = (answer.observation or "")[:12_000]
                thought = str(step.get("thought", "")).replace("\n", " ")[:300] or f"I should use {action}."
                if action == "web_search":
                    q = str(step.get("query", ""))[:200]
                    inv.queries.append(q)
                    return f"Thought: {thought}\nAction: {action}\nAction Input: {json.dumps({'query': q})}"
                return f"Thought: {thought}\nAction: {action}\nAction Input: {{}}"
            final = step.get("final") if action == "final" and isinstance(step, dict) else None
            if isinstance(final, dict):
                final = inv.cite(final, inv) if inv.cite else _cites_to_steps(final, len(inv.steps))
                ids = inv.ids(inv) if inv.ids else {f"S{i}" for i in range(1, len(inv.steps) + 1)}
                problems = inv.check(final, ids) + ([] if inv.steps or not inv.send_steps else ["read no tool"])
            else:
                problems = ["no final review in the answer" if action == "final" else f"unknown action {action!r}"]
            if not problems:
                return FINAL + json.dumps(final)
            self._events.append({"event": "agent.check", "task": task_key, "step": inv.calls, "problems": problems[:5], "retry": not inv.retried})
            if inv.retried:
                reason = f"{task_key}'s answer failed its checks after one retry: {'; '.join(problems[:3])}"
                self._events.append({"event": "model.stop", "task": task_key, "kind": "checks", "reason": reason[:500]})
                raise RuntimeError(reason)
            inv.retried = True
            inv.feedback = _feedback_codes(problems, bool(inv.steps))
