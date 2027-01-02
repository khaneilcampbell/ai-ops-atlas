"""Approved sandbox tools for a crew job (ATLAS-AGENT-DEV-001 step 4).

The worker never runs tool code itself: it holds the runtime key and has network. It sends the tool's
input to the tool sandbox service (ops/tool-sandbox/server.py) over the Unix socket both containers share,
and the service runs the approved, sha256-pinned code with no network and no env. An unreachable or failing
tool is missing evidence, never a failed job.

Only the tools a job's policy names run (the site puts them in limits.tools when Pages var
ATLAS_TOOL_SANDBOX is on and the agent holds tool.run_sandboxed). Each result becomes one data block the
crew may cite as X1, X2... after the pages and the shop sales counts.
"""

from __future__ import annotations

import json
import os
import socket
from typing import Any, Callable

SOCKET = os.environ.get("ATLAS_TOOL_SOCKET", "/run/atlas-tools/sandbox.sock")
TIMEOUT_S = 15
MAX_REPLY = 512 * 1024

# policy tool name -> sandbox tool id. One entry per approved tool (catalog/skills/skills.yaml kind: tool).
SANDBOX_TOOLS = {"price_evidence": "price-evidence"}


def call_socket(tool: str, data: dict[str, Any], path: str = SOCKET) -> dict[str, Any]:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as c:
        c.settimeout(TIMEOUT_S)
        c.connect(path)
        c.sendall(json.dumps({"tool": tool, "data": data}).encode() + b"\n")
        buf = b""
        while not buf.endswith(b"\n") and len(buf) <= MAX_REPLY:
            chunk = c.recv(65536)
            if not chunk:
                break
            buf += chunk
    res = json.loads(buf.decode("utf-8"))
    if not isinstance(res, dict):
        raise ValueError("the sandbox's answer isn't an object")
    return res


def tool_input(tool: str, sources: list[dict[str, str]], commerce: Any) -> dict[str, Any]:
    if tool == "price_evidence":
        return {"sources": [{"id": s["id"], "text": s["text"]} for s in sources[:8]],
                "band": {"min_usd": float(commerce.price_min_usd), "max_usd": float(commerce.price_max_usd)}}
    raise KeyError(tool)


MAX_TEXT = 8_000


def compact(output: dict[str, Any]) -> str:
    """What the model sees: the summary and per-source counts first, then as many observations as fit."""
    head = {k: output[k] for k in ("tool", "version", "band", "summary", "by_source", "notes") if k in output}
    obs = [o for o in output.get("observations") or [] if isinstance(o, dict)]
    text = json.dumps({**head, "observations": []}, ensure_ascii=False)
    for n in range(len(obs), 0, -1):
        t = json.dumps({**head, "observations": obs[:n], **({"observations_shown": f"{n} of {len(obs)}"} if n < len(obs) else {})}, ensure_ascii=False)
        if len(t) <= MAX_TEXT:
            return t
    return text[:MAX_TEXT]


def run_sandbox_tools(tools: frozenset[str] | set[str], sources: list[dict[str, str]], commerce: Any, events: list[dict[str, Any]],
                      call: Callable[[str, dict[str, Any]], dict[str, Any]] = call_socket) -> list[dict[str, Any]]:
    """Runs each approved tool the policy names, in a fixed order. Returns the results that worked, numbered X1.."""
    out: list[dict[str, Any]] = []
    for name in sorted(t for t in tools if t in SANDBOX_TOOLS):
        tid = SANDBOX_TOOLS[name]
        if not sources:
            events.append({"event": "tool.skipped", "tool": tid, "reason": "no page was read"})
            continue
        try:
            res = call(tid, tool_input(name, sources, commerce))
        except FileNotFoundError:
            events.append({"event": "tool.unavailable", "tool": tid, "reason": "the tool sandbox isn't running on this worker"})
            continue
        except Exception as e:  # noqa: BLE001 - a tool that can't answer is missing evidence
            events.append({"event": "tool.unavailable", "tool": tid, "reason": f"{type(e).__name__}: {str(e)[:160]}"})
            continue
        if not res.get("ok") or not isinstance(res.get("output"), dict):
            events.append({"event": "tool.failed", "tool": tid, "reason": str(res.get("error", "no output"))[:300], "ms": res.get("ms")})
            continue
        xid = f"X{len(out) + 1}"
        out.append({"id": xid, "tool": tid, "version": str(res.get("version") or ""), "sha256": str(res.get("sha256") or ""), "output": res["output"], "text": compact(res["output"])})
        summary = res["output"].get("summary") if isinstance(res["output"].get("summary"), dict) else {}
        events.append({"event": "tool.ran", "tool": tid, "id": xid, "ms": res.get("ms"), "sha256": res.get("sha256"), "count": summary.get("count")})
    return out
