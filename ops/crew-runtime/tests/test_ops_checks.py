"""ATLAS-021 regression (VELOCITY-001, Jan 2): what the operations crew's checks accept, pinned.

The site's instructions (server/runtime/crew.ts OPS_SECURITY_CITE, OPS_APPROVAL_RULE) tell Connor and Andre
these rules. Every live run on Jan 2 failed on Connor citing C2 or Andre's S ids, and on plan steps with a
change word but no needs_approval. These tests keep the checks exactly that strict. No CrewAI needed.
"""

import unittest

from atlas_crew.validate import check_action_plan, check_security_review

FIDS = {"F1", "F2"}
IDS = {"C1"}  # runner.py: Connor's only evidence block is the record counts
MEMBERS = ("benjaire-ops-monitor", "soc-detection-lead")


class SecurityEvidence(unittest.TestCase):
    def test_c1_passes(self):
        a = {"risks": [{"finding": "F1", "severity": "medium", "evidence": ["C1"]}], "no_risk_found": ["F2"]}
        self.assertEqual(check_security_review(a, FIDS, IDS), [])

    def test_andre_step_ids_or_his_answer_block_fail(self):
        for bad in (["S1"], ["C2"], ["C1", "S2"], []):
            a = {"risks": [{"finding": "F1", "severity": "medium", "evidence": bad}], "no_risk_found": ["F2"]}
            self.assertEqual(check_security_review(a, FIDS, IDS), ["security_review.F1.evidence: cite the data blocks Atlas sent"], bad)


class PlanApproval(unittest.TestCase):
    def step(self, **over):
        return {"actions": [{"order": 1, "action": "Review the failed jobs", "owner": "khaneil", "from": ["F1"], "needs_approval": False, "changes_production": False, **over}]}

    def test_advice_without_change_passes(self):
        self.assertEqual(check_action_plan(self.step(), FIDS, MEMBERS), [])

    def test_change_word_or_production_flag_needs_boolean_true(self):
        for over in ({"action": "Enable the alert"}, {"action": "Rotate the key"}, {"changes_production": True}, {"action": "Change the limit", "needs_approval": "true"}):
            self.assertEqual(len(check_action_plan(self.step(**over), FIDS, MEMBERS)), 1, over)
        for over in ({"action": "Enable the alert", "needs_approval": True}, {"changes_production": True, "needs_approval": True}):
            self.assertEqual(check_action_plan(self.step(**over), FIDS, MEMBERS), [], over)


if __name__ == "__main__":
    unittest.main()
