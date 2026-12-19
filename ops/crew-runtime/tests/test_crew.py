"""End-to-end shadow runs through real CrewAI 1.15.54 with scripted answers (no network, $0).

Skipped when CrewAI isn't installed (the main CI job). Run where it is:
  python -m venv v && v/bin/pip install -r ops/crew-runtime/requirements.txt
  v/bin/python -m unittest discover -s ops/crew-runtime/tests -t ops/crew-runtime
"""

import copy
import json
import unittest
from pathlib import Path

try:
    import crewai  # noqa: F401
    HAVE = True
except ImportError:
    HAVE = False

from atlas_crew import runner
from atlas_crew.transport import ScriptedTransport

FIX = Path(__file__).resolve().parent.parent / "fixtures"
BASE = json.loads((FIX / "shadow-mission.json").read_text())
BASE["profile"] = json.loads((FIX / "leila-profile.json").read_text())


def job(**over):
    j = copy.deepcopy(BASE)
    j.update(over)
    j["idempotency_key"] = over.get("idempotency_key", f"test:{id(j)}")
    return j


def go(j, answers=None, **kw):
    t = ScriptedTransport(answers if answers is not None else j["shadow"]["answers"])
    pages = j["shadow"]["pages"]
    return runner.run_job(j, transport=t, fetcher=lambda u: pages[u], require_switch=False, **kw), t


@unittest.skipUnless(HAVE, "CrewAI not installed")
class ShadowCrew(unittest.TestCase):
    def test_full_pilot_three_calls_all_checks(self):
        r, t = go(job())
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(r["summary"].startswith("SHADOW RUN"))
        self.assertEqual([c["task"] for c in t.calls], ["market_research", "product_brief", "launch_kit"])
        e = r["execution"]
        self.assertEqual(e["usage"]["calls"], 3)
        self.assertEqual(e["usage"]["cost_usd"], 0.0)
        self.assertEqual(set(e["checks"]), {"market_research", "product_brief", "launch_kit"})
        self.assertTrue(all(not v for v in e["checks"].values()))
        self.assertEqual({s["id"] for s in e["sources"]}, {"E1", "E2", "E3"})
        self.assertTrue(e["sources"][0]["flagged_injection"])
        for k in ("correlation_id", "mission_id", "agent_id", "idempotency_key"):
            self.assertTrue(e[k])
        self.assertIn("Shadow run", r["report_markdown"])

    def test_selective_context(self):
        _, t = go(job())
        # Research sees the evidence; the brief and launch kit get earlier answers, so they're bigger.
        self.assertGreater(t.calls[1]["prompt_chars"], 0)
        self.assertGreater(t.calls[2]["prompt_chars"], t.calls[1]["prompt_chars"])

    def test_no_go_skips_launch_kit(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["product_brief"]["decision"] = "no_go"
        r, t = go(j, a)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertEqual(len(t.calls), 2)
        self.assertTrue(r["execution"]["launch_skipped"])

    def test_call_limit_stops_crew(self):
        r, t = go(job(limits={**BASE["limits"], "max_model_calls": 2}))
        self.assertEqual(r["status"], "failed")
        self.assertIn("calls", r["execution"]["stop"])
        self.assertEqual(len(t.calls), 2)

    def test_cancel_before_any_call(self):
        r, t = go(job(), cancelled=lambda: "emergency stop in Mission Control")
        self.assertEqual(r["status"], "failed")
        self.assertIn("cancelled", r["execution"]["stop"])
        self.assertEqual(t.calls, [])

    def test_bad_answer_fails_checks_without_repair(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["market_research"]["candidates"][0]["evidence"] = ["E7"]
        r, _ = go(j, a)
        self.assertEqual(r["status"], "failed")
        self.assertTrue(any("never read" in f for f in r["findings"]))

    def test_refused_transport_fails_closed(self):
        r, t = go(job(), {})
        self.assertEqual(r["status"], "failed")
        self.assertIn("refused", r["execution"]["stop"])

    def test_duplicate_delivery_runs_once(self):
        j = job(idempotency_key="dup-key-1")
        r1, t1 = go(j)
        r2, t2 = go(copy.deepcopy(j))
        self.assertEqual(len(t2.calls), 0)
        self.assertTrue(r2.get("replayed"))
        self.assertEqual(r1["summary"], r2["summary"])


class Gates(unittest.TestCase):
    """Refusals that happen before CrewAI is even imported."""

    def test_switch_and_flags(self):
        r = runner.run_job(job(), transport=ScriptedTransport({}), fetcher=lambda u: "", require_switch=True)
        self.assertIn("ATLAS_CREW_RUNTIME", r["summary"])
        r = runner.run_job(job(flags={}), transport=ScriptedTransport({}), fetcher=lambda u: "", require_switch=False)
        self.assertIn("hasn't switched", r["summary"])
        r = runner.run_job(job(work="operations.cloud_review"), transport=ScriptedTransport({}), fetcher=lambda u: "", require_switch=False)
        self.assertIn("runs research.product_intelligence", r["summary"])

    def test_missing_ids_and_forbidden_tool(self):
        j = job()
        del j["correlation_id"]
        self.assertIn("correlation_id", runner.run_job(j, transport=ScriptedTransport({}), fetcher=lambda u: "", require_switch=False)["summary"])
        r = runner.run_job(job(limits={"tools": ["stripe"]}), transport=ScriptedTransport({}), fetcher=lambda u: "", require_switch=False)
        self.assertIn("never runs stripe", r["summary"])

    def test_no_evidence_no_model_call(self):
        t = ScriptedTransport({})
        r = runner.run_job(job(sources=["https://evil.example/x"]), transport=t, fetcher=lambda u: "x", require_switch=False)
        self.assertIn("No source could be read", r["summary"])
        self.assertEqual(t.calls, [])


if __name__ == "__main__":
    unittest.main()
