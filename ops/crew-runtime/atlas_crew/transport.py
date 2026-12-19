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


class TransportRefused(RuntimeError):
    pass


class Transport(Protocol):
    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]], prior: dict[str, Any]) -> Answer: ...


# Fixed on the site (server/runtime/crew.ts CREW_TASKS): one call per task, in this order.
TASK_CALL = {"market_research": 1, "product_brief": 2, "launch_kit": 3, "ops_review": 1, "security_review": 2, "action_plan": 3}


def c_to_e(value: Any, n_sources: int) -> Any:
    """The site numbers data blocks C1.. with the pages first, so C<i> is the job's source E<i>."""
    if isinstance(value, dict):
        return {k: c_to_e(v, n_sources) for k, v in value.items()}
    if isinstance(value, list):
        return [c_to_e(v, n_sources) for v in value]
    if isinstance(value, str) and len(value) <= 4 and value[:1] == "C" and value[1:].isdigit() and 1 <= int(value[1:]) <= n_sources:
        return "E" + value[1:]
    return value


class ScriptedTransport:
    def __init__(self, answers: dict[str, Any], model: str = "scripted-shadow"):
        self.answers = answers
        self.model = model
        self.calls: list[dict[str, Any]] = []

    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]] | None = None, prior: dict[str, Any] | None = None) -> Answer:
        self.calls.append({"call": call, "task": task_key, "schema": schema, "prompt_chars": len(prompt), "system_chars": len(system), "sources": len(sources or []), "prior": sorted(prior or {})})
        if task_key not in self.answers:
            raise TransportRefused(f"No scripted answer for {task_key}.")
        a = self.answers[task_key]
        text = a if isinstance(a, str) else json.dumps(a)
        return Answer(text=text, model=self.model, input_tokens=(len(system) + len(prompt)) // 4, output_tokens=len(text) // 4, simulated=True)


class GatewayTransport:
    def __init__(self, site: str, token: str, worker_id: str, job_id: str, live: bool, opener: Callable[..., Any] = urllib.request.urlopen):
        if not site.startswith("https://"):
            raise ValueError("ATLAS_SITE_URL must be https.")
        if len(token) < 32:
            raise ValueError("ATLAS_RUNTIME_TOKEN is missing.")
        self.url = site.rstrip("/") + "/api/hooks/runtime/infer"
        self.token, self.worker_id, self.job_id, self.live, self.opener = token, worker_id, job_id, live, opener

    def infer(self, *, call: int, task_key: str, schema: str, system: str, prompt: str, sources: list[dict[str, str]] | None = None, prior: dict[str, Any] | None = None) -> Answer:
        # The site builds the prompt itself from fixed task instructions; only data goes up: the pages read
        # and the crew's earlier answers. CrewAI's own prompt text stays on the worker.
        sources = sources or []
        body = json.dumps({"worker_id": self.worker_id, "job_id": self.job_id, "call": TASK_CALL.get(task_key, call), "task_key": task_key, "sources": sources, "prior": prior or {}, "live": self.live}).encode()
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
        answer = c_to_e(data.get("answer"), len(sources))
        return Answer(text=json.dumps(answer) if not isinstance(answer, str) else answer, model=str(data.get("model", "")),
                      input_tokens=int(u.get("input_tokens", 0)), output_tokens=int(u.get("output_tokens", 0)), cost_usd=float(u.get("cost_usd", 0.0)), provider_ref=data.get("log_id"))
