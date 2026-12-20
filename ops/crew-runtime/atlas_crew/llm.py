"""The only model CrewAI sees: a BaseLLM that asks the guard, then the Atlas transport.

CrewAI never gets a provider key or a LiteLLM model name, so it can't reach a provider on its own. Every
call is counted against the job's limits before it is made and priced after it returns.
"""

from __future__ import annotations

import json
from typing import Any

from crewai.llms.base_llm import BaseLLM

from .guard import Guard
from .transport import Transport

# CrewAI's agent loop reads "Final Answer:". The transport returns only the answer, so it is wrapped here.
FINAL = "Thought: I have the evidence I need.\nFinal Answer: "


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

    def __init__(self, *, transport: Transport, guard: Guard, task_schemas: dict[str, str], events: list[dict], sources: list[dict[str, str]] | None = None, prior_for: Any = None, **kw: Any):
        super().__init__(model="atlas-gateway", provider="atlas", **kw)
        object.__setattr__(self, "_transport", transport)
        object.__setattr__(self, "_guard", guard)
        object.__setattr__(self, "_schemas", task_schemas)
        object.__setattr__(self, "_events", events)
        object.__setattr__(self, "_sources", sources or [])
        object.__setattr__(self, "_prior_for", prior_for or (lambda task: {}))

    def call(self, messages: Any, tools: Any = None, callbacks: Any = None, available_functions: Any = None, from_task: Any = None, from_agent: Any = None, response_model: Any = None) -> str:
        task_key = getattr(from_task, "name", None) or "unknown"
        schema = self._schemas.get(task_key)
        if not schema:
            raise RuntimeError(f"Task {task_key} has no answer shape on record, so no call was made.")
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
