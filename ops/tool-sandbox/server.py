"""Tool sandbox service (ATLAS-AGENT-DEV-001, step 4).

Runs on the Oracle VM as its own container (ops/oracle-runtime/compose.yaml, service tool-sandbox): no
network, no env file, read-only root, its own small memory and process limits. It listens on a Unix
socket in a volume it shares with the crew worker and answers one request per connection:

    {"tool": "<id>", "data": {...}}   ->   {"ok": true, "output": {...}, "ms": 23, "sha256": "..."}

The worker only names a tool. What runs, and which sha256 it must have, come from tools/manifest.json in
this checkout (src/skills/toolManifest.test.ts ties it to catalog/skills/skills.yaml and to the files), so
a worker can't point it at other code. Each run goes through sandbox.run_tool: pin check, static check,
a child Python with an empty environment, resource limits and the audit hook. One run at a time.

Usage: python3 -I server.py <socket path> <repo root>
"""

from __future__ import annotations

import json
import os
import socket
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sandbox import MAX_INPUT_KB, Limits, run_tool  # noqa: E402

MAX_REQUEST = MAX_INPUT_KB * 1024 + 4096
READ_TIMEOUT_S = 5


def load_manifest(root: Path) -> dict[str, dict]:
    """tools/manifest.json: {"tools": {id: {entry, sha256, sandbox: {timeout_ms, memory_mb, max_output_kb}}}}."""
    raw = json.loads((root / "tools" / "manifest.json").read_text(encoding="utf-8"))
    out: dict[str, dict] = {}
    for tid, t in (raw.get("tools") or {}).items():
        entry = str(t.get("entry", ""))
        if entry != f"tools/{tid}/tool.py" or len(str(t.get("sha256", ""))) != 64:
            continue  # a malformed entry is simply not runnable
        out[tid] = t
    return out


def handle(request: bytes, root: Path, manifest: dict[str, dict]) -> dict:
    try:
        req = json.loads(request.decode("utf-8"))
    except ValueError:
        return {"ok": False, "error": "request is not JSON"}
    if not isinstance(req, dict) or not isinstance(req.get("tool"), str) or not isinstance(req.get("data"), dict):
        return {"ok": False, "error": "request is {tool, data}"}
    t = manifest.get(req["tool"])
    if t is None:
        return {"ok": False, "error": f"{req['tool'][:60]} is not an approved tool"}
    sb = t.get("sandbox") or {}
    limits = Limits(int(sb.get("timeout_ms", 10_000)), int(sb.get("memory_mb", 96)), int(sb.get("max_output_kb", 256)))
    res = run_tool(root / "tools" / req["tool"], t["sha256"], req["data"], limits)
    return {**res, "tool": req["tool"], "version": t.get("version")}


def _read(conn: socket.socket) -> bytes | None:
    conn.settimeout(READ_TIMEOUT_S)
    buf = b""
    while len(buf) <= MAX_REQUEST:
        chunk = conn.recv(65536)
        if not chunk:
            return buf
        buf += chunk
        if buf.endswith(b"\n"):
            return buf
    return None


def serve(sock_path: str, root: Path, *, once: bool = False) -> None:
    # compose.yaml runs the worker with --abort-on-container-exit, so this service must never exit: a missing
    # or broken manifest means no approved tools, not a stopped worker.
    try:
        manifest = load_manifest(root)
    except (OSError, ValueError, AttributeError) as e:
        print(f"tool-sandbox: no usable tools/manifest.json ({type(e).__name__}); every request is refused", flush=True)
        manifest = {}
    try:
        os.unlink(sock_path)
    except FileNotFoundError:
        pass
    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(sock_path)
    os.chmod(sock_path, 0o660)
    srv.listen(4)
    print(f"tool-sandbox: {len(manifest)} approved tool(s): {', '.join(sorted(manifest)) or 'none'}", flush=True)
    while True:
        conn, _ = srv.accept()
        with conn:
            try:
                raw = _read(conn)
                res = {"ok": False, "error": "request is too large"} if raw is None else handle(raw, root, manifest)
            except Exception as e:  # noqa: BLE001 - one bad request never stops the service
                res = {"ok": False, "error": f"sandbox error: {type(e).__name__}"}
            try:
                conn.sendall(json.dumps(res).encode() + b"\n")
            except OSError:
                pass
            if res.get("ok"):
                print(f"tool-sandbox: ran {res.get('tool')} in {res.get('ms')} ms", flush=True)
            else:
                print(f"tool-sandbox: refused: {str(res.get('error'))[:160]}", flush=True)
        if once:
            srv.close()
            break


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    serve(sys.argv[1], Path(sys.argv[2]).resolve())
