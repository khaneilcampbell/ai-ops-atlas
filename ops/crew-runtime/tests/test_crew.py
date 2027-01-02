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
    kw.setdefault("sleep", lambda s: None)  # scripted answers: no minute rate limit to wait out
    return runner.run_job(j, transport=t, fetcher=lambda u: pages[u], require_switch=False, **kw), t


@unittest.skipUnless(HAVE, "CrewAI not installed")
class ShadowCrew(unittest.TestCase):
    ORDER = ["niche_scout", "market_analysis", "brand_strategy", "visual_identity", "copy_seo", "launch_plan"]

    def test_six_specialists_six_calls_all_checks(self):
        r, t = go(job())
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(r["summary"].startswith("SHADOW RUN"))
        self.assertEqual([c["task"] for c in t.calls], self.ORDER)
        e = r["execution"]
        self.assertEqual(e["usage"]["calls"], 6)
        self.assertEqual(e["usage"]["cost_usd"], 0.0)
        self.assertEqual(set(e["checks"]), set(self.ORDER))
        self.assertTrue(all(not v for v in e["checks"].values()), e["checks"])
        self.assertEqual(e["task_calls"], {k: i + 1 for i, k in enumerate(self.ORDER)})
        self.assertEqual(e["crew"]["lead"], "benjaire-product-lab")
        self.assertEqual([s["key"] for s in e["crew"]["specialists"]], self.ORDER)
        self.assertEqual({s["id"] for s in e["sources"]}, {"E1", "E2", "E3"})
        self.assertTrue(e["sources"][0]["flagged_injection"])
        for k in ("correlation_id", "mission_id", "agent_id", "idempotency_key"):
            self.assertTrue(e[k])
        md = r["report_markdown"]
        self.assertIn("Shadow run", md)
        for role in ("Digital Product Niche Scout", "Brand Strategist", "Visual Identity Director", "Launch Asset Planner"):
            self.assertIn(role, md)
        self.assertIn("Steady Month", md)

    def test_real_crewai_agents_and_original_context(self):
        from crewai import Agent, Crew, Process, Task
        from atlas_crew.crews import product_intelligence as pi
        from atlas_crew.policy import RuntimePolicy
        from atlas_crew.profiles import build as build_spec

        from atlas_crew.guard import Guard
        from atlas_crew.llm import AtlasLLM

        llm = AtlasLLM(transport=ScriptedTransport({}), guard=Guard(RuntimePolicy()), task_schemas=pi.SCHEMAS, events=[])
        crew = pi.build(build_spec(BASE["profile"], "benjaire-product-lab"), llm, RuntimePolicy(), "obj", "<evidence/>")
        self.assertIsInstance(crew, Crew)
        self.assertEqual(crew.process, Process.sequential)
        self.assertEqual(len(crew.agents), 6)
        self.assertTrue(all(isinstance(a, Agent) and not a.allow_delegation and not a.tools for a in crew.agents))
        self.assertEqual([a.role for a in crew.agents], [sp["role"] for sp in pi.SPECIALISTS])
        self.assertTrue(all(isinstance(t, Task) for t in crew.tasks))
        ctx = {t.name: [c.name for c in t.context] for t in crew.tasks}
        # The original brand_crew.py context lists, unchanged.
        self.assertEqual(ctx, {"niche_scout": [], "market_analysis": ["niche_scout"], "brand_strategy": ["niche_scout", "market_analysis"],
                               "visual_identity": ["market_analysis", "brand_strategy"], "copy_seo": ["market_analysis", "brand_strategy"],
                               "launch_plan": ["market_analysis", "brand_strategy", "visual_identity", "copy_seo"]})
        # Only the two research specialists get the public pages.
        self.assertEqual([t.name for t in crew.tasks if "<evidence/>" in t.description], ["niche_scout", "market_analysis"])

    def test_selective_context(self):
        _, t = go(job())
        self.assertEqual([c["prior"] for c in t.calls], [[], ["niche_scout"], ["market_analysis", "niche_scout"], ["brand_strategy", "market_analysis"],
                                                         ["brand_strategy", "market_analysis"], ["brand_strategy", "copy_seo", "market_analysis", "visual_identity"]])

    def test_no_go_skips_the_four_brand_specialists(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["market_analysis"]["decision"] = "no_go"
        r, t = go(j, a)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertEqual([c["task"] for c in t.calls], ["niche_scout", "market_analysis"])
        self.assertTrue(r["execution"]["launch_skipped"])
        self.assertEqual(r["execution"]["crew"]["skipped"], ["brand_strategy", "visual_identity", "copy_seo", "launch_plan"])
        self.assertIn("did not run", r["summary"])

    def test_launch_step_that_publishes_needs_approval(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["launch_plan"]["weeks"][0]["actions"][4]["needs_approval"] = False
        r, _ = go(j, a)
        self.assertEqual(r["status"], "failed")
        self.assertTrue(any("needs_approval" in f for f in r["findings"]))

    def test_n8n_tool_counts_are_citable_only_when_the_site_attached_them(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["market_analysis"]["buyer_sentiment"]["evidence"] = ["E1", "T1"]
        read = {"tool": "n8n.shop_sales", "workflow": "n1GGHZV9PzHeSS8c", "state": "read"}
        t = ScriptedTransport(a, tools={"niche_scout": [read], "market_analysis": [read]})
        r = runner.run_job(j, transport=t, fetcher=lambda u: j["shadow"]["pages"][u], require_switch=False, sleep=lambda s: None)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertEqual([x["task"] for x in r["execution"]["tools"]], ["niche_scout", "market_analysis"])
        self.assertIn("n8n.shop_sales (T1)", r["report_markdown"])
        r2, _ = go(job(), a)  # no tool answer attached: T1 is an invented source
        self.assertEqual(r2["status"], "failed")
        self.assertTrue(any("T1" in f and "never read" in f for f in r2["findings"]))

    def test_sandbox_tool_result_is_sent_and_citable_as_x1(self):
        import atlas_crew.runner as rmod
        j = job(limits={**BASE["limits"], "tools": ["public_page", "price_evidence"]})
        a = copy.deepcopy(j["shadow"]["answers"])
        a["market_analysis"]["buyer_sentiment"]["evidence"] = ["E1", "X1"]
        t = ScriptedTransport(a)
        real = rmod.run_sandbox_tools
        try:
            rmod.run_sandbox_tools = lambda tools, sources, commerce, events: real(tools, sources, commerce, events, call=lambda tid, d: {
                "ok": True, "version": "1.0.0", "sha256": "b" * 64, "ms": 20, "output": {"summary": {"count": 2}, "observations": []}})
            r = runner.run_job(j, transport=t, fetcher=lambda u: j["shadow"]["pages"][u], require_switch=False, sleep=lambda s: None)
        finally:
            rmod.run_sandbox_tools = real
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertEqual(r["execution"]["sandbox_tools"][0]["id"], "X1")
        self.assertIn("price-evidence", r["report_markdown"])
        self.assertTrue(all(c["tool_results"] == ["X1"] for c in t.calls if c["sources"]))
        r2, _ = go(job(), a)  # the tool didn't run: X1 is an invented source
        self.assertEqual(r2["status"], "failed")

    def test_missing_tool_sandbox_never_fails_the_job(self):
        j = job(limits={**BASE["limits"], "tools": ["public_page", "price_evidence"]})
        r, _ = go(j)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(any(e["event"] == "tool.unavailable" for e in r["execution"]["events"]))

    def test_call_limit_stops_crew(self):
        r, t = go(job(limits={**BASE["limits"], "max_model_calls": 4}))
        self.assertEqual(r["status"], "failed")
        self.assertIn("calls", r["execution"]["stop"])
        self.assertEqual(len(t.calls), 4)

    def test_cancel_before_any_call(self):
        r, t = go(job(), cancelled=lambda: "emergency stop in Mission Control")
        self.assertEqual(r["status"], "failed")
        self.assertIn("cancelled", r["execution"]["stop"])
        self.assertEqual(t.calls, [])

    def test_bad_answer_fails_checks_without_repair(self):
        j = job()
        a = copy.deepcopy(j["shadow"]["answers"])
        a["niche_scout"]["candidates"][0]["evidence"] = ["E7"]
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

    def test_unreadable_page_says_why(self):
        # ATLAS-019, 2026-12-30: benjaire.com couldn't be read on the worker and the report didn't say why.
        import urllib.error

        def blocked(u):
            raise urllib.error.HTTPError(u, 403, "Forbidden", None, None)

        t = ScriptedTransport({})
        r = runner.run_job(job(), transport=t, fetcher=blocked, require_switch=False)
        self.assertIn("No source could be read", r["summary"])
        self.assertIn("HTTP 403", r["summary"])
        self.assertEqual(t.calls, [])
        self.assertTrue(any(e.get("reason") == "HTTP 403" for e in r["execution"]["events"]))


if __name__ == "__main__":
    unittest.main()


class Transports(unittest.TestCase):
    def test_tool_block_ids_become_t_ids(self):
        from atlas_crew.transport import c_to_e
        self.assertEqual(c_to_e({"evidence": ["C1", "C2", "C3", "C4"]}, 2, 1), {"evidence": ["E1", "E2", "T1", "C4"]})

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
        a = g.infer(call=99, task_key="brand_strategy", schema="s", system="SYSTEM PROMPT", prompt="PROMPT", sources=[{"url": "https://etsy.com/x", "text": "t"}], prior={"niche_scout": {"a": 1}})
        self.assertEqual(json.loads(a.text)["evidence"], ["E1"])
        self.assertEqual(sent[0]["call"], 8)  # fixed by task, not by the caller
        self.assertNotIn("system", sent[0])
        self.assertNotIn("prompt", sent[0])
        self.assertEqual(sent[0]["prior"], {"niche_scout": {"a": 1}})
        with self.assertRaisesRegex(TransportRefused, "409"):
            g.infer(call=1, task_key="niche_scout", schema="s", system="", prompt="", sources=[], prior={})
        self.assertEqual(len(sent), 2)

    def test_worker_job_from_claim_and_context(self):
        claimed = {"job_id": "j1", "work": runner.WORK, "agent_id": "benjaire-product-lab", "envelope": {"mission_id": "m", "mission_code": "PRODUCT-INTEL-001", "correlation_id": "c", "idempotency_key": "k", "objective": "o"}}
        j = runner.worker_job(claimed, {"flags": {"crew_runtime": True}, "sources": ["https://benjaire.com/"], "allowed_hosts": ["benjaire.com"]})
        self.assertEqual((j["job_id"], j["mission_id"], j["idempotency_key"], j["flags"]["crew_runtime"]), ("j1", "m", "k", True))


def search_job():
    j = job(limits={**BASE["limits"], "tools": ["public_page", "web_search"], "max_model_calls": 11, "max_iter": 4})
    a = copy.deepcopy(j["shadow"]["answers"])
    niche, market = a["niche_scout"], a["market_analysis"]
    niche["candidates"][0]["evidence"] = niche["candidates"][0]["evidence"] + ["C4"]  # the site's 4th block: search 1
    a["niche_scout"] = [{"thought": "TEST: check demand first.", "action": "web_search", "query": "irregular income budget planner etsy"},
                        {"thought": "TEST: enough.", "action": "final", "final": niche}]
    a["market_analysis"] = [{"thought": "TEST: top shops.", "action": "web_search", "query": "best freelancer budget planner shops"},
                            {"thought": "TEST: reviews.", "action": "web_search", "query": "freelancer planner reviews complaints"},
                            {"thought": "TEST: enough.", "action": "final", "final": market}]
    return j, a


@unittest.skipUnless(HAVE, "CrewAI not installed")
class SearchingResearchers(unittest.TestCase):
    """The agentic standard for research: the scout and analyst pick their own Google searches."""

    def test_scout_and_analyst_search_then_answer(self):
        j, a = search_job()
        r, t = go(j, a)
        self.assertEqual(r["status"], "completed", r["summary"])
        calls = [(c["task"], c["call"], c["observations"]) for c in t.calls[:5]]
        self.assertEqual(calls, [("niche_scout", 1, []), ("niche_scout", 2, ["irregular income budget planner etsy"]),
                                 ("market_analysis", 4, []), ("market_analysis", 5, ["best freelancer budget planner shops"]),
                                 ("market_analysis", 6, ["best freelancer budget planner shops", "freelancer planner reviews complaints"])])
        self.assertEqual([c["task"] for c in t.calls[5:]], ["brand_strategy", "visual_identity", "copy_seo", "launch_plan"])
        self.assertEqual(r["execution"]["web_searches"], ["irregular income budget planner etsy", "best freelancer budget planner shops", "freelancer planner reviews complaints"])
        self.assertIn("| W1 | irregular income budget planner etsy |", r["report_markdown"])
        self.assertIn("    - W1\n", r["report_markdown"])  # the scout's C4 (the site's 4th block) became W1

    def test_citing_a_search_that_never_ran_gets_one_retry(self):
        j, a = search_job()
        bad = copy.deepcopy(a["niche_scout"][1])
        bad["final"]["candidates"][0]["evidence"] = ["C9"]
        a["niche_scout"].insert(1, bad)
        r, t = go(j, a)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(any(ev.get("event") == "agent.check" and ev.get("task") == "niche_scout" for ev in r["execution"]["events"]))

    def test_without_web_search_in_the_limits_nobody_searches(self):
        r, t = go(job())
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(all(not c["observations"] for c in t.calls))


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
    def test_andre_investigates_then_connor_and_the_plan(self):
        r, t = ops_go(ops_job())
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertTrue(r["summary"].startswith("SHADOW RUN"))
        self.assertEqual([c["task"] for c in t.calls], ["ops_review"] * 3 + ["security_review", "action_plan"])
        # What Atlas's rules check reads (src/accountability/verification.ts LABELLED, CONFIDENCE, RECOMMENDATION).
        self.assertRegex(r["summary"], r"(?i)\[(S\d+|assumption|estimate|verified)")
        self.assertRegex(r["summary"], r"(?i)\bconfidence: (low|medium|high)\b")
        self.assertRegex(r["summary"], r"(?i)\brecommend(ation)?\b")
        # Andre's calls are numbered 1, 2, 3 and carry only the names of the tools he picked so far.
        self.assertEqual([(c["call"], c["steps"]) for c in t.calls[:3]], [(1, []), (2, ["mission_board"]), (3, ["mission_board", "database_health"])])
        self.assertEqual([c["prior"] for c in t.calls[3:]], [["ops_review"], ["ops_review", "security_review"]])
        self.assertEqual([c["sources"] for c in t.calls], [0] * 5)  # the site attaches the records, not the runtime
        e = r["execution"]
        self.assertEqual(e["crew"], ["benjaire-ops-monitor", "soc-detection-lead"])
        self.assertEqual(e["investigation"], {"steps": ["mission_board", "database_health"], "calls": 3, "retried": False})
        self.assertIn("S1: tool mission_board", r["report_markdown"])
        self.assertIn('"S2"', r["report_markdown"])  # Andre's C2 is his second step
        self.assertEqual(e["usage"]["calls"], 5)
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

    def test_missed_verdict_fails(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["security_review"]["no_risk_found"] = []
        r, _ = ops_go(ops_job(), a)
        self.assertIn("no verdict on F2", " ".join(r["findings"]))

    def test_a_weak_answer_gets_one_retry_with_a_fixed_note(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        good = copy.deepcopy(a["ops_review"][2])
        a["ops_review"][2]["final"]["findings"][0]["evidence"] = ["C9"]  # a block he never read
        a["ops_review"].insert(3, good)
        r, t = ops_go(ops_job(), a)
        self.assertEqual(r["status"], "completed", r["summary"])
        self.assertEqual([c["feedback"] for c in t.calls if c["task"] == "ops_review"], [[], [], [], ["evidence"]])
        self.assertTrue(r["execution"]["investigation"]["retried"])
        self.assertIn("one retry given", r["report_markdown"])

    def test_second_weak_answer_stops_the_crew(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["ops_review"][2]["final"]["findings"][0]["evidence"] = ["C9"]
        a["ops_review"].insert(3, copy.deepcopy(a["ops_review"][2]))
        r, t = ops_go(ops_job(), a)
        self.assertEqual(r["status"], "failed")
        self.assertIn("after one retry", r["summary"])
        self.assertNotIn("security_review", [c["task"] for c in t.calls])

    def test_answering_without_reading_a_tool_is_refused(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["ops_review"] = [a["ops_review"][2], a["ops_review"][2]]
        r, t = ops_go(ops_job(), a)
        self.assertEqual(r["status"], "failed")
        self.assertEqual([c["feedback"] for c in t.calls if c["task"] == "ops_review"], [[], ["no_tools"]])

    def test_step_limit_stops_an_endless_investigation(self):
        a = copy.deepcopy(OPS["shadow"]["answers"])
        a["ops_review"] = [{"thought": "TEST", "action": "cloud_worker"}] * 6
        r, t = ops_go(ops_job(), a)
        self.assertEqual(r["status"], "failed")
        self.assertLessEqual(sum(1 for c in t.calls if c["task"] == "ops_review"), 5)
        self.assertIn("steps", r["summary"])

    def test_no_tools_in_the_limits_means_no_run(self):
        j = ops_job()
        j["limits"]["tools"] = []
        r, t = ops_go(j)
        self.assertEqual(r["status"], "failed")
        self.assertEqual(t.calls, [])
