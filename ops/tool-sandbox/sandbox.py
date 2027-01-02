"""Tool sandbox runner (ATLAS-AGENT-DEV-001, step 2).

Runs one approved tool once: checks the code's sha256 against its registry pin, re-runs the static
check, then starts a child Python with an empty environment, isolated mode (-I -S -B), a fresh temporary
working folder and hard resource limits (CPU time, address space, open files, file size, no new
processes). The child's audit hook blocks sockets, processes, C libraries, files and imports outside
the allowlist. On Oracle the sandbox container adds network_mode none and no env file (step 4); this
runner is the same in CI, in tests and there.

Usage: python3 -I sandbox.py <tool_dir> <sha256> < input.json
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from checker import ALLOWED_IMPORTS, check_source  # noqa: E402

# Ceilings; a tool's registry entry may ask for less (src/skills/types.ts TOOL_LIMITS must match).
MAX_TIMEOUT_MS = 10_000
MAX_MEMORY_MB = 96
MAX_OUTPUT_KB = 1024
MAX_INPUT_KB = 1024


@dataclass
class Limits:
    timeout_ms: int = MAX_TIMEOUT_MS
    memory_mb: int = MAX_MEMORY_MB
    max_output_kb: int = 256

    def clamp(self) -> "Limits":
        return Limits(min(self.timeout_ms, MAX_TIMEOUT_MS), min(self.memory_mb, MAX_MEMORY_MB), min(self.max_output_kb, MAX_OUTPUT_KB))


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _limit_child(limits: Limits):
    def apply() -> None:
        import resource
        cpu = max(1, -(-limits.timeout_ms // 1000))
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
        # Address space: the interpreter itself needs room, so the cap is the tool's memory plus a base.
        mem = (limits.memory_mb + 64) * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (mem, mem))
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        resource.setrlimit(resource.RLIMIT_NOFILE, (16, 16))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        if hasattr(resource, "RLIMIT_NPROC"):
            try:
                resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
            except (ValueError, OSError):
                pass
        os.setsid()
    return apply


def run_tool(tool_dir: Path, pinned_sha256: str, data: object, limits: Limits | None = None, *, skip_static_check: bool = False) -> dict:
    """Run tools/<id>/tool.py on data. Returns {ok, output|error, ms, sha256}. Never raises for tool faults."""
    lim = (limits or Limits()).clamp()
    tool = Path(tool_dir) / "tool.py"
    started = time.monotonic()
    result = lambda ok, **kw: {"ok": ok, "ms": round((time.monotonic() - started) * 1000), **kw}  # noqa: E731
    if not tool.is_file():
        return result(False, error="no tool.py")
    digest = sha256_of(tool)
    if digest != pinned_sha256:
        return result(False, error="tool.py does not match its registry pin; refusing to run", sha256=digest)
    source = tool.read_text(encoding="utf-8")
    if not skip_static_check:
        problems = check_source(source)
        if problems:
            return result(False, error="static check failed: " + "; ".join(problems), sha256=digest)
    payload = json.dumps(data, ensure_ascii=False)
    if len(payload.encode()) > MAX_INPUT_KB * 1024:
        return result(False, error=f"input is over {MAX_INPUT_KB} KB", sha256=digest)
    with tempfile.TemporaryDirectory(prefix="atlas-tool-") as work:
        try:
            proc = subprocess.run(
                [sys.executable, "-I", "-S", "-B", str(HERE / "bootstrap.py"), str(tool), ",".join(sorted(ALLOWED_IMPORTS))],
                input=payload.encode(),
                capture_output=True,
                cwd=work,
                env={},
                timeout=lim.timeout_ms / 1000,
                preexec_fn=_limit_child(lim),
                close_fds=True,
            )
        except subprocess.TimeoutExpired:
            return result(False, error=f"stopped after {lim.timeout_ms} ms", sha256=digest)
    if len(proc.stdout) > lim.max_output_kb * 1024:
        return result(False, error=f"output is over {lim.max_output_kb} KB", sha256=digest)
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", "replace").strip()[-400:]
        if proc.returncode < 0:
            err = f"killed by signal {-proc.returncode} (limit reached)" + (f": {err}" if err else "")
        return result(False, error=err or f"exit {proc.returncode}", sha256=digest)
    try:
        output = json.loads(proc.stdout.decode("utf-8"))
    except ValueError:
        return result(False, error="output is not JSON", sha256=digest)
    if not isinstance(output, dict):
        return result(False, error="output must be a JSON object", sha256=digest)
    return result(True, output=output, sha256=digest)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(json.dumps(run_tool(Path(sys.argv[1]), sys.argv[2], json.load(sys.stdin))))
