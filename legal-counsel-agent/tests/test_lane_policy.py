import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent
POLICY = json.loads((ROOT.parent / "lane-policy.json").read_text(encoding="utf-8"))


class LegalCounselLanePolicyTests(unittest.TestCase):

    def test_policy_fixture_is_loaded_from_lane_root(self):
        self.assertEqual(POLICY["schema"], "heavenzfire.legal-counsel-agent-lane.v1")

    def test_all_six_required_issue_spotting_lanes_exist(self):
        ids = {lane["id"] for lane in POLICY["lanes"]}
        self.assertEqual(len(ids), 6)
        self.assertTrue({
            "texas_nonprofit_formation_fiscal_sponsorship",
            "charitable_solicitation",
            "hipaa_privacy",
            "banking",
            "sovereign_ai_contracts",
            "foia_texas_pia",
        }.issubset(ids))

    def test_citation_policy_requires_primary_sources_and_marks_uncited_unverified(self):
        policy = POLICY["citation_policy"]
        self.assertIn("primary source", policy["rule"].lower())
        self.assertIn("statutes and enacted legislation", policy["primary_sources_only"])
        self.assertEqual(policy["uncited_claim_status"], "UNVERIFIED")
        self.assertIn("Never invent", policy["integrity"])

    def test_human_licensed_counsel_signoff_is_a_hard_gate(self):
        gates = POLICY["human_counsel_gates"]
        self.assertTrue(gates["ai_cannot_sign_off"])
        self.assertTrue(gates["owner_approval_does_not_replace_counsel"])
        self.assertEqual(gates["default"], "BLOCKED_PENDING_LICENSED_COUNSEL_SIGNOFF")
        self.assertIn("any filing or submission", gates["required_before"])
        self.assertIn("relying on a legal conclusion", gates["required_before"])

    def test_privilege_and_confidentiality_warnings_are_explicit(self):
        warnings = POLICY["confidentiality_and_privilege"]
        self.assertIn("Do not assume", warnings["warning"])
        self.assertIn("does not create an attorney-client relationship", warnings["warning"])
        self.assertTrue(any("sensitive personal information" in item for item in warnings["handling"]))

    def test_all_external_and_high_impact_actions_are_disabled(self):
        controls = POLICY["hard_controls"]
        for key in (
            "filing_enabled", "external_contact_enabled", "spend_enabled",
            "credentials_access_enabled", "public_posting_enabled",
            "deployment_enabled", "payment_enabled",
            "contract_execution_enabled", "merge_to_main_enabled",
        ):
            self.assertFalse(controls[key], key)

    def test_lane_is_research_only_not_legal_advice(self):
        self.assertEqual(POLICY["status"], "RESEARCH_ONLY_NOT_LEGAL_ADVICE")
        self.assertIn("acting as a lawyer", POLICY["role"]["prohibited"])
        self.assertIn("giving legal advice to rely on", POLICY["role"]["prohibited"])


if __name__ == "__main__":
    unittest.main()
