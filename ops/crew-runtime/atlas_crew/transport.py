"""Where a model call goes. The runtime never holds a model key.

GatewayTransport posts to the Atlas site's runtime route (POST /api/hooks/runtime/infer, worker key
ATLAS_RUNTIME_TOKEN). The site decides whether the call may happen with the gateway's own checks
(emergency stop, the agent's grants, data class, quota, provider switch, budget), calls the provider
itself and returns a schema-checked answer. That route is the next step and waits on Khaneil's approval;
until it exists the site answers 404 and the job fails closed.

ScriptedTransport replays fixed answers for shadow runs and tests. It makes no network call, costs $0,
and every answer it returns is marked simulated, so nothing it produces can be taken for research.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable, Protocol


@dataclass
class Answer:
    text: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    simulated: bool = False
    provider_ref: str | None = None
    tools: list[dict[str, Any]] | None = None  # tool answers the site attached to this call (state read/unavailable)
    observation: str | None = None  # an agentic step that picked a tool: what the site read or found for it
    signed: list[dict[str, Any]] | None = None  # web search: results the site signed, sent back on later steps


class TransportRefused(RuntimeError):
    pass


class Transport(Protocol):
    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]], prior: dict[str, Any], steps: list[str] | None = None, feedback: list[str] | None = None, observations: list[dict[str, Any]] | None = None) -> Answer: ...


# Fixed on the site (server/runtime/crew.ts CREW_TASKS): one call per task, in this order.
# Andre's ops_review is an investigation of up to 5 calls, numbered by the runtime (llm.py), so it isn't here.
# Leila's scout and analyst search in steps (calls 1-3 and 4-7, numbered by the runtime), so they aren't here either.
TASK_CALL = {"brand_strategy": 8, "visual_identity": 9, "copy_seo": 10, "launch_plan": 11,
             "security_review": 6, "action_plan": 7}


def c_to_e(value: Any, n_sources: int, n_tools: int = 0, n_sandbox: int = 0) -> Any:
    """The site numbers data blocks C1.. with the pages first, then the tool answers it attached, then the
    sandbox tool results the worker sent, so C<i> is the job's source E<i>, C<n_sources + j> is tool answer
    T<j> and C<n_sources + n_tools + k> is sandbox result X<k>."""
    if isinstance(value, dict):
        return {k: c_to_e(v, n_sources, n_tools, n_sandbox) for k, v in value.items()}
    if isinstance(value, list):
        return [c_to_e(v, n_sources, n_tools, n_sandbox) for v in value]
    if isinstance(value, str) and len(value) <= 4 and value[:1] == "C" and value[1:].isdigit():
        i = int(value[1:])
        if 1 <= i <= n_sources:
            return "E" + value[1:]
        if n_sources < i <= n_sources + n_tools:
            return f"T{i - n_sources}"
        if n_sources + n_tools < i <= n_sources + n_tools + n_sandbox:
            return f"X{i - n_sources - n_tools}"
    return value


class ScriptedTransport:
    def __init__(self, answers: dict[str, Any], model: str = "scripted-shadow", tools: dict[str, list[dict[str, Any]]] | None = None):
        self.answers = answers
        self.model = model
        self.tools = tools or {}
        self.calls: list[dict[str, Any]] = []
        # Sandbox tool results (sandbox_tools.py) sent with the pages, as the gateway transport does.
        self.tool_results: list[dict[str, Any]] = []

    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]] | None = None, prior: dict[str, Any] | None = None, steps: list[str] | None = None, feedback: list[str] | None = None, observations: list[dict[str, Any]] | None = None) -> Answer:
        self.calls.append({"call": call, "task": task_key, "schema": schema, "prompt_chars": len(prompt), "system_chars": len(system), "sources": len(sources or []), "prior": sorted(prior or {}),
                           "tool_results": [t["id"] for t in self.tool_results] if sources else [],
                           "steps": list(steps or []), "feedback": list(feedback or []), "observations": [o.get("label") for o in observations or []]})
        if task_key not in self.answers:
            raise TransportRefused(f"No scripted answer for {task_key}.")
        a = self.answers[task_key]
        observation = None
        if isinstance(a, list):  # an agentic task: one scripted step per call, in order
            n = sum(1 for c in self.calls if c["task"] == task_key)
            if n > len(a):
                raise TransportRefused(f"No scripted step {n} for {task_key}.")
            a = a[n - 1]
            if isinstance(a, dict) and a.get("action") not in (None, "final"):
                observation = f"SIMULATED {'results for ' + repr(a.get('query')) if a['action'] == 'web_search' else 'counts for ' + a['action']}"
        signed = [{"kind": "web_search", "label": a["query"], "text": observation, "sig": "simulated"}] if isinstance(a, dict) and a.get("action") == "web_search" else None
        text = a if isinstance(a, str) else json.dumps(a)
        return Answer(text=text, model=self.model, input_tokens=(len(system) + len(prompt)) // 4, output_tokens=len(text) // 4, simulated=True, tools=self.tools.get(task_key), observation=observation, signed=signed)


class GatewayTransport:
    def __init__(self, site: str, token: str, worker_id: str, job_id: str, live: bool, opener: Callable[..., Any] = urllib.request.urlopen):
        if not site.startswith("https://"):
            raise ValueError("ATLAS_SITE_URL must be https.")
        if len(token) < 32:
            raise ValueError("ATLAS_RUNTIME_TOKEN is missing.")
        self.url = site.rstrip("/") + "/api/hooks/runtime/infer"
        self.token, self.worker_id, self.job_id, self.live, self.opener = token, worker_id, job_id, live, opener
        # Sandbox tool results for this job (sandbox_tools.py): sent with the pages on each research call, as
        # compact text. Derived only from those pages, so the site treats them like the pages: data, not orders.
        self.tool_results: list[dict[str, Any]] = []

    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]] | None = None, prior: dict[str, Any] | None = None, steps: list[str] | None = None, feedback: list[str] | None = None, observations: list[dict[str, Any]] | None = None) -> Answer:
        # The site builds the prompt itself from fixed task instructions; only data goes up: the pages read
        # and the crew's earlier answers. CrewAI's own prompt text stays on the worker.
        sources = sources or []
        payload: dict[str, Any] = {"worker_id": self.worker_id, "job_id": self.job_id, "call": TASK_CALL.get(task_key, call), "task_key": task_key, "sources": sources, "prior": prior or {}, "live": self.live}
        if sources and self.tool_results:
            payload["tool_results"] = [{"id": t["id"], "tool": t["tool"], "version": t["version"], "sha256": t["sha256"], "text": t["text"]} for t in self.tool_results]
        if steps is not None:  # an agentic step: only the tool names Andre picked; the site reads them itself
            payload["steps"] = list(steps)
            payload["feedback"] = list(feedback or [])
        if observations is not None:  # a search step: the results the site signed earlier, sent back as they came
            payload["observations"] = list(observations)
        body = json.dumps(payload).encode()
        req = urllib.request.Request(self.url, data=body, method="POST", headers={"authorization": f"Bearer {self.token}", "content-type": "application/json", "user-agent": "atlas-crew-runtime/1"})
        try:
            with self.opener(req, timeout=120) as res:
                data = json.loads(res.read() or b"{}")
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = json.loads(e.read() or b"{}").get("message", "")
            except Exception:  # noqa: BLE001 - the status is enough
                pass
            # One owner for retries: the site and the mission engine. The runtime never retries a refusal.
            raise TransportRefused(f"Atlas refused the call ({e.code}). {detail}".strip()) from None
        if data.get("state") != "answered":
            raise TransportRefused(f"Atlas did not answer: {data.get('state')} {data.get('reason', '')}".strip())
        u = data.get("usage") or {}
        tools = [t for t in data.get("tools") or [] if isinstance(t, dict)]
        # A step answer's ids are mapped by the investigation (llm.py), which knows every block it was sent.
        agentic = steps is not None or observations is not None
        answer = data.get("answer") if agentic else c_to_e(data.get("answer"), len(sources), sum(1 for t in tools if t.get("state") == "read"), len(self.tool_results) if sources else 0)
        return Answer(text=json.dumps(answer) if not isinstance(answer, str) else answer, model=str(data.get("model", "")),
                      input_tokens=int(u.get("input_tokens", 0)), output_tokens=int(u.get("output_tokens", 0)), cost_usd=float(u.get("cost_usd", 0.0)), provider_ref=data.get("log_id"), tools=tools,
                      observation=data.get("observation") if isinstance(data.get("observation"), str) else None,
                      signed=[o for o in data.get("signed") or [] if isinstance(o, dict)][:4])
