"""price-evidence tests, run through the real sandbox (ATLAS-AGENT-DEV-001 step 3).

python3 -m unittest discover -s tools/price-evidence -p 'test_*.py'
"""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "ops" / "tool-sandbox"))

from checker import check_source  # noqa: E402
from sandbox import Limits, run_tool, sha256_of  # noqa: E402

LIMITS = Limits(timeout_ms=5000, memory_mb=64, max_output_kb=256)


def run(data):
    return run_tool(HERE, sha256_of(HERE / "tool.py"), data, LIMITS)


def pick(obj, path):
    for part in path.split("."):
        obj = obj[part]
    return obj


class PriceEvidence(unittest.TestCase):
    def test_passes_the_static_check(self):
        self.assertEqual(check_source((HERE / "tool.py").read_text()), [])

    def test_regression_set(self):
        runs = json.loads((HERE / "evals" / "runs.json").read_text())["runs"]
        self.assertGreaterEqual(len(runs), 3)
        for case in runs:
            r = run(case["input"])
            self.assertTrue(r["ok"], (case["id"], r))
            for path, want in case["expect"].items():
                self.assertEqual(pick(r["output"], path), want, (case["id"], path))

    def test_every_price_is_tied_to_a_source_it_was_given(self):
        r = run({"band": {"min_usd": 5, "max_usd": 35}, "sources": [{"id": "E1", "text": "$8 and $9"}, {"id": "E2", "text": "$30"}, {"text": "$999 with no id"}]})
        ids = {o["source_id"] for o in r["output"]["observations"]}
        self.assertEqual(ids, {"E1", "E2"})
        self.assertEqual(r["output"]["summary"]["count"], 3)

    def test_marks_range_ends(self):
        obs = run({"band": {"min_usd": 5, "max_usd": 35}, "sources": [{"id": "E1", "text": "prices $3 to $12"}]})["output"]["observations"]
        self.assertEqual([(o["price_usd"], o["range_end"]) for o in obs], [(3, "low"), (12, "high")])

    def test_refuses_a_bad_band(self):
        self.assertIn("error", run({"band": {"min_usd": 40, "max_usd": 5}, "sources": []})["output"])
        self.assertIn("error", run({"sources": []})["output"])

    def test_says_when_there_is_nothing_to_cite(self):
        out = run({"band": {"min_usd": 5, "max_usd": 35}, "sources": [{"id": "E1", "text": "no prices"}]})["output"]
        self.assertEqual(out["evidence"], [])
        self.assertTrue(out["notes"])

    def test_stays_fast_on_the_largest_input(self):
        text = ("Listing $12.99 " * 700)[:12_000]
        r = run({"band": {"min_usd": 5, "max_usd": 35}, "sources": [{"id": f"E{i}", "text": text} for i in range(1, 9)]})
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["output"]["summary"]["count"], 200)
        self.assertLess(r["ms"], 5000)


if __name__ == "__main__":
    unittest.main()
