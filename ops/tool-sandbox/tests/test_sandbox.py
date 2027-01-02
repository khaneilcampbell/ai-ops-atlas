"""Tests for the tool sandbox (ATLAS-AGENT-DEV-001 step 2). Standard library only; run in CI's Security job.

python3 -m unittest discover -s ops/tool-sandbox/tests -t ops/tool-sandbox
"""

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from checker import check_source  # noqa: E402
from sandbox import Limits, run_tool, sha256_of  # noqa: E402

FIX = HERE / "fixtures"


def run(name, data=None, limits=None, **kw):
    d = FIX / name
    return run_tool(d, sha256_of(d / "tool.py"), data if data is not None else {}, limits, **kw)


class StaticCheck(unittest.TestCase):
    def test_accepts_a_pure_tool(self):
        self.assertEqual(check_source((FIX / "good" / "tool.py").read_text()), [])

    def test_refuses_escapes(self):
        cases = {
            "import os\ndef run(d):\n    return {}\n": "import os",
            "import socket\ndef run(d):\n    return {}\n": "import socket",
            "from subprocess import run as r\ndef run(d):\n    return {}\n": "subprocess",
            "def run(d):\n    return {'x': eval('1')}\n": "eval",
            "def run(d):\n    return {'x': open('/etc/passwd').read()}\n": "open",
            "def run(d):\n    return {'x': ().__class__.__bases__}\n": "dunder",
            "def run(d):\n    return {'x': getattr(d, 'x')}\n": "getattr",
            "def go(d):\n    return {}\n": "run(data)",
            "def run(a, b):\n    return {}\n": "run(data)",
        }
        for src, want in cases.items():
            self.assertTrue(any(want in p for p in check_source(src)), (src, check_source(src)))


class ReportedEscapes(unittest.TestCase):
    """PR #915 code scanning (2027-01-02): a tool reached the bootstrap's globals through dataclasses.sys.modules
    and switched the audit hook off. Both layers must hold on their own."""

    def test_checker_refuses_module_table_paths(self):
        for name in ("main_escape", "builtins_escape"):
            problems = "\n".join(check_source((FIX / name / "tool.py").read_text()))
            self.assertIn("attribute sys is not allowed", problems, name)
            self.assertIn("attribute modules is not allowed", problems, name)
        for src in ("import typing\ndef run(d):\n    return typing.re\n",
                    "from operator import attrgetter\ndef run(d):\n    return {}\n",
                    "import collections\ndef run(d):\n    return collections._sys\n",
                    "def run(d):\n    return {'x': '__main__'}\n"):
            self.assertNotEqual(check_source(src), [], src)
        self.assertEqual(check_source("def run(d):\n    x = dict(d)\n    return x.copy()\n"), [])

    def test_hook_holds_even_when_the_tool_rewrites_the_bootstrap(self):
        r = run("main_escape", skip_static_check=True)
        self.assertFalse(r["ok"], r)
        self.assertIn("blocked", r["error"])

    def test_builtins_and_c_modules_stay_blocked(self):
        r = run("builtins_escape", skip_static_check=True)
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["output"], {"gc": "PermissionError", "import": "PermissionError", "open": "PermissionError", "posix": "PermissionError"})


class Sandbox(unittest.TestCase):
    def test_runs_a_good_tool(self):
        r = run("good", {"values": [3, 1, 2, "x"]})
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["output"], {"count": 3, "median": 2})

    def test_refuses_code_that_does_not_match_its_pin(self):
        r = run_tool(FIX / "good", "0" * 64, {})
        self.assertFalse(r["ok"])
        self.assertIn("registry pin", r["error"])

    def test_refuses_code_that_fails_the_static_check(self):
        r = run("evil_import")
        self.assertFalse(r["ok"])
        self.assertIn("static check failed", r["error"])

    def test_child_sees_no_environment_even_past_the_static_check(self):
        import os
        os.environ["ATLAS_RUNTIME_TOKEN"] = "not-a-real-secret"
        try:
            r = run("env_peek", skip_static_check=True)
        finally:
            del os.environ["ATLAS_RUNTIME_TOKEN"]
        # Either the import is blocked or the child's environment holds nothing from the parent. Python
        # itself may add LC_CTYPE (PEP 538 locale coercion); that is the only key allowed.
        self.assertTrue((not r["ok"] and "blocked" in r["error"]) or (r["ok"] and set(r["output"]["env"]) <= {"LC_CTYPE"}), r)

    def test_audit_hook_blocks_sockets_past_the_static_check(self):
        r = run("socket_escape", skip_static_check=True)
        self.assertFalse(r["ok"])
        self.assertIn("blocked", r["error"])

    def test_stops_an_endless_loop(self):
        r = run("loop", limits=Limits(timeout_ms=1500))
        self.assertFalse(r["ok"])
        self.assertLess(r["ms"], 6000)

    def test_stops_a_memory_bomb(self):
        r = run("memory", limits=Limits(memory_mb=32))
        self.assertFalse(r["ok"], r)

    def test_caps_output(self):
        r = run("big_output", limits=Limits(max_output_kb=64))
        self.assertFalse(r["ok"])
        self.assertIn("output is over", r["error"])

    def test_reports_a_tool_error_without_raising(self):
        r = run("raises", {"zero": 0})
        self.assertFalse(r["ok"])
        self.assertIn("ZeroDivisionError", r["error"])

    def test_limits_never_exceed_the_ceilings(self):
        self.assertEqual(Limits(60_000, 4096, 9999).clamp(), Limits(10_000, 96, 1024))


if __name__ == "__main__":
    unittest.main()
