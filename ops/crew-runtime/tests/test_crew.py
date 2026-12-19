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
        self.assertEqual([c["prior"] for c in t.calls], [[], ["market_research"], ["market_research", "product_brief"]])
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


class Transports(unittest.TestCase):
    def test_c_ids_become_job_source_ids(self):
        from atlas_crew.transport import c_to_e
        v = c_to_e({"evidence": ["C1", "C3", "C4"], "x": [{"evidence": ["C2"]}], "name": "C1 ideas"}, 3)
        self.assertEqual(v["evidence"], ["E1", "E3", "C4"])  # C4 = an earlier answer, not a page: left for the checks
        self.assertEqual(v["x"][0]["evidence"], ["E2"])
        self.assertEqual(v["name"], "C1 ideas")

    def test_gateway_sends_data_not_prompts_and_never_retries(self):
        import io
        import urllib.error

        from atlas_crew.transport import GatewayTransport, TransportRefused

        sent = []

        class Res(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def opener(req, timeout):
            sent.append(json.loads(req.data))
            if len(sent) == 1:
                return Res(json.dumps({"state": "answered", "answer": {"evidence": ["C1"]}, "model": "gemini-x", "usage": {"input_tokens": 10, "output_tokens": 5, "cost_usd": 0}, "log_id": "L1"}).encode())
            raise urllib.error.HTTPError(req.full_url, 409, "held", {}, io.BytesIO(b'{"message":"no claim"}'))

        g = GatewayTransport("https://atlas.example", "t" * 40, "w-1", "job-1", live=True, opener=opener)
        a = g.infer(call=9, task_key="product_brief", schema="s", system="SYSTEM PROMPT", prompt="PROMPT", sources=[{"url": "https://etsy.com/x", "text": "t"}], prior={"market_research": {"a": 1}})
        self.assertEqual(json.loads(a.text)["evidence"], ["E1"])
        self.assertEqual(sent[0]["call"], 2)  # fixed by task, not by the caller
        self.assertNotIn("system", sent[0])
        self.assertNotIn("prompt", sent[0])
        self.assertEqual(sent[0]["prior"], {"market_research": {"a": 1}})
        with self.assertRaisesRegex(TransportRefused, "409"):
            g.infer(call=1, task_key="market_research", schema="s", system="", prompt="", sources=[], prior={})
        self.assertEqual(len(sent), 2)

    def test_worker_job_from_claim_and_context(self):
        claimed = {"job_id": "j1", "work": runner.WORK, "agent_id": "benjaire-product-lab", "envelope": {"mission_id": "m", "mission_code": "PRODUCT-INTEL-001", "correlation_id": "c", "idempotency_key": "k", "objective": "o"}}
        j = runner.worker_job(claimed, {"flags": {"crew_runtime": True}, "sources": ["https://benjaire.com/"], "allowed_hosts": ["benjaire.com"]})
        self.assertEqual((j["job_id"], j["mission_id"], j["idempotency_key"], j["flags"]["crew_runtime"]), ("j1", "m", "k", True))


OPS = json.loads((FIX / "ops-shadow-mission.json").read_text())
OPS["profiles"] = {a: json.loads((FIX / f).read_text()) for a, f in (("benjaire-ops-monitor", "andre-profile.json"), ("soc-detection-lead", "connor-profile.json"))}


def ops_job(**over):
    j = copy.deepcopy(OPS)
    j.update(over)
    j["idempotency_key"] = over.get("idempotency_key", f"ops:{id(j)}")
    return j


def ops_go(j, answers=None):
    t = ScriptedTransport(answers if answers is not None else j["shadow"]["answers"])
    return runner.run_job(j, transport=t, fetcher=lambda u: "", require_switch=False), t


@unittest.skipUnless(HAVE, "CrewAI not installed")
class OpsCrew(unittest.TestCase):
    def test_two_agents_three_calls_all_checks(self):
        r, t = ops_go(ops_job())
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(r["summary"].startswith("SHADOW RUN"))
        self.assertEqual([c["task"] for c in t.calls], ["ops_review", "security_review", "action_plan"])
        self.assertEqual([c["prior"] for c in t.calls], [[], ["ops_review"], ["ops_review", "security_review"]])
        self.assertEqual([c["sources"] for c in t.calls], [0, 0, 0])  # the site attaches the records, not the runtime
        e = r["execution"]
        self.assertEqual(e["crew"], ["benjaire-ops-monitor", "soc-detection-lead"])
        self.assertEqual(e["usage"]["calls"], 3)
        self.assertEqual(e["usage"]["cost_usd"], 0.0)
        self.assertTrue(all(not v for v in e["checks"].values()), e["checks"])
        self.assertIn("(needs approval)", " ".join(r["findings"]))
        self.assertIn("Connor Walsh", r["report_markdown"])

    def test_builds_each_agent_from_its_own_profile(self):
        j = ops_job()
        del j["profiles"]["soc-detection-lead"]
        r, t = ops_go(j)
        self.assertEqual(r["status"], "failed")
        self.assertIn("soc-detection-lead", r["summary"])
        self.assertEqual(t.calls, [])

    def test_only_andre_leads(self):
        r, t = ops_go(ops_job(agent_id="soc-detection-lead"))
        self.assertEqual(r["status"], "failed")
        self.assertEqual(t.calls, [])

    def test_production_change_without_approval_fails(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["action_plan"]["actions"][1]["needs_approval"] = False
        r, _ = ops_go(ops_job(), a)
        self.assertEqual(r["status"], "failed")
        self.assertIn("needs_approval", " ".join(r["findings"]))

    def test_uncited_finding_and_missed_verdict_fail(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["ops_review"]["findings"][0]["evidence"] = ["C9"]
        a["security_review"]["no_risk_found"] = []
        r, _ = ops_go(ops_job(), a)
        joined = " ".join(r["findings"])
        self.assertIn("F1.evidence", joined)
        self.assertIn("no verdict on F2", joined)
