"""Stdlib-only tests for sandbox tools on the worker (ATLAS-AGENT-DEV-001 step 4).

python3 -m unittest discover -s ops/crew-runtime/tests -t ops/crew-runtime
"""

import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path

from atlas_crew.policy import CommerceParams, PolicyError, from_envelope
from atlas_crew.sandbox_tools import MAX_TEXT, call_socket, compact, run_sandbox_tools
from atlas_crew.transport import c_to_e

ROOT = Path(__file__).resolve().parents[3]
SOURCES = [{"id": "E1", "text": "Printable planner $12.99. Bundle of 5 for $40. Stickers $3"}]


class PolicyAllowsOnlyNamedTools(unittest.TestCase):
    def test_price_evidence_is_a_read_tool_at_level_1(self):
        p = from_envelope({"autonomy": 1, "tools": ["public_page", "price_evidence"]}, [])
        self.assertIn("price_evidence", p.tools)

    def test_level_0_refuses_it(self):
        with self.assertRaises(PolicyError):
            from_envelope({"autonomy": 0, "tools": ["price_evidence"]}, [])


class RunTools(unittest.TestCase):
    def test_runs_only_what_the_policy_names(self):
        calls = []
        out = run_sandbox_tools(frozenset({"public_page"}), SOURCES, CommerceParams(), [], call=lambda t, d: calls.append(t) or {})
        self.assertEqual((out, calls), ([], []))

    def test_missing_sandbox_is_missing_evidence_not_a_failure(self):
        events = []

        def gone(tool, data):
            raise FileNotFoundError("no socket")

        self.assertEqual(run_sandbox_tools(frozenset({"price_evidence"}), SOURCES, CommerceParams(), events, call=gone), [])
        self.assertEqual(events[0]["event"], "tool.unavailable")
        self.assertIn("isn't running", events[0]["reason"])

    def test_refusal_is_recorded(self):
        events = []
        out = run_sandbox_tools(frozenset({"price_evidence"}), SOURCES, CommerceParams(), events, call=lambda t, d: {"ok": False, "error": "tool.py does not match its registry pin"})
        self.assertEqual(out, [])
        self.assertEqual(events[0]["event"], "tool.failed")

    def test_sends_the_pages_and_the_band(self):
        seen = {}

        def fake(tool, data):
            seen.update(tool=tool, data=data)
            return {"ok": True, "output": {"summary": {"count": 3}}, "version": "1.0.0", "sha256": "a" * 64, "ms": 20}

        events = []
        out = run_sandbox_tools(frozenset({"price_evidence"}), SOURCES, CommerceParams(price_min_usd=5, price_max_usd=35), events, call=fake)
        self.assertEqual(seen["tool"], "price-evidence")
        self.assertEqual(seen["data"]["band"], {"min_usd": 5.0, "max_usd": 35.0})
        self.assertEqual(seen["data"]["sources"], SOURCES)
        self.assertEqual(out[0]["id"], "X1")
        self.assertEqual(events[-1]["event"], "tool.ran")


class CompactText(unittest.TestCase):
    def test_fits_and_says_how_many_are_shown(self):
        obs = [{"source_id": "E1", "price_usd": i, "range_end": None, "context": "x" * 100} for i in range(200)]
        t = compact({"tool": "price-evidence", "summary": {"count": 200}, "observations": obs})
        self.assertLessEqual(len(t), MAX_TEXT)
        self.assertIn("of 200", json.loads(t)["observations_shown"])


class SiteNumbering(unittest.TestCase):
    def test_sandbox_blocks_follow_pages_and_tools(self):
        self.assertEqual(c_to_e(["C1", "C2", "C3", "C4"], 2, 1, 1), ["E1", "E2", "T1", "X1"])
        self.assertEqual(c_to_e("C3", 2, 0, 1), "X1")


class RealSandbox(unittest.TestCase):
    """The worker's client against the real service and the real pinned tool, over a Unix socket."""

    def test_round_trip(self):
        sys.path.insert(0, str(ROOT / "ops" / "tool-sandbox"))
        from server import serve

        with tempfile.TemporaryDirectory() as d:
            path = str(Path(d) / "s.sock")
            t = threading.Thread(target=serve, args=(path, ROOT), kwargs={"once": True}, daemon=True)
            t.start()
            for _ in range(50):
                if Path(path).exists():
                    break
                threading.Event().wait(0.05)
            events = []
            out = run_sandbox_tools(frozenset({"price_evidence"}), SOURCES, CommerceParams(), events, call=lambda tool, data: call_socket(tool, data, path))
            t.join(5)
        self.assertEqual(len(out), 1, events)
        s = out[0]["output"]["summary"]
        self.assertEqual((s["count"], s["in_band"]), (3, 1))
        self.assertEqual(out[0]["version"], "1.0.0")


if __name__ == "__main__":
    unittest.main()
