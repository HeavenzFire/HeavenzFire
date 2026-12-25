import json
import unittest
from pathlib import Path

from dots_guardian import (
    DECISION_ABSTAIN,
    DECISION_DENY,
    REQUIRED_LAUNCH_GATES,
    REQUIRED_ROUTE_STAGES,
    SWITCHES_THAT_MUST_REMAIN_OFF,
    evaluate_guardian,
)


class DotsGuardianPolicyTests(unittest.TestCase):
    def load_policy(self):
        return json.loads(Path(__file__).with_name("dots-guardian-policy.json").read_text(encoding="utf-8"))

    def test_default_policy_abstains_and_keeps_all_switches_off(self):
        policy = self.load_policy()
        result = evaluate_guardian(policy)
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertFalse(result["execution_authorized"])
        for key in SWITCHES_THAT_MUST_REMAIN_OFF:
            self.assertIs(policy["switches"][key], False)

    def test_missing_policy_fields_abstain(self):
        self.assertEqual(evaluate_guardian({})["decision"], DECISION_ABSTAIN)

    def test_invalid_policy_object_denies(self):
        self.assertEqual(evaluate_guardian(None)["decision"], DECISION_DENY)

    def test_any_execution_switch_not_explicitly_off_denies(self):
        for key in SWITCHES_THAT_MUST_REMAIN_OFF:
            policy = self.load_policy()
            policy["switches"][key] = True
            result = evaluate_guardian(policy)
            self.assertEqual(result["decision"], DECISION_DENY, key)
            self.assertFalse(result["execution_authorized"])

    def test_missing_or_false_gate_abstains(self):
        policy = self.load_policy()
        policy["required_launch_gates"][REQUIRED_LAUNCH_GATES[0]] = True
        result = evaluate_guardian(policy)
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertIn(REQUIRED_LAUNCH_GATES[1], result["missing_gates"])

    def test_route_stages_must_be_verified_with_evidence_refs(self):
        policy = self.load_policy()
        policy["route_evidence_stages"][0]["status"] = "VERIFIED"
        result = evaluate_guardian(policy)
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertEqual(len(result["missing_route_stages"]), len(REQUIRED_ROUTE_STAGES))

    def test_all_route_stages_need_evidence_references(self):
        policy = self.load_policy()
        policy["route_evidence_stages"] = [
            {"stage": stage, "status": "VERIFIED", "evidence_ref": "sha256:" + ("a" * 64)}
            for stage in REQUIRED_ROUTE_STAGES
        ]
        result = evaluate_guardian(policy)
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertIn("REQUIRED_GOVERNANCE_OR_CONTROL_GATES_UNVERIFIED", result["reasons"])

    def test_even_all_gates_and_route_evidence_never_activate_execution(self):
        policy = self.load_policy()
        policy["required_launch_gates"] = {key: True for key in REQUIRED_LAUNCH_GATES}
        policy["route_evidence_stages"] = [
            {"stage": stage, "status": "VERIFIED", "evidence_ref": "sha256:" + ("b" * 64)}
            for stage in REQUIRED_ROUTE_STAGES
        ]
        result = evaluate_guardian(policy)
        self.assertEqual(result["status"], "READY_FOR_SEPARATE_GOVERNANCE_REVIEW")
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertFalse(result["execution_authorized"])
        for key in SWITCHES_THAT_MUST_REMAIN_OFF:
            self.assertIs(policy["switches"][key], False)

    def test_missing_stage_is_not_assumed_verified(self):
        policy = self.load_policy()
        policy["route_evidence_stages"] = []
        result = evaluate_guardian(policy)
        self.assertEqual(result["decision"], DECISION_ABSTAIN)
        self.assertEqual(set(result["missing_route_stages"]), set(REQUIRED_ROUTE_STAGES))

    def test_policy_does_not_allow_child_data_or_telemetry(self):
        policy = self.load_policy()
        self.assertIs(policy["privacy"]["child_data_in_repository_or_prompts"], False)
        self.assertIs(policy["privacy"]["no_telemetry"], True)
        self.assertIs(policy["privacy"]["no_advertising_or_sale"], True)

    def test_government_payment_gap_is_not_claimed_as_proven(self):
        policy = self.load_policy()
        self.assertIs(policy["evidence_policy"]["government_payment_gap_is_hypothesis_until_program_specific_primary_records_reconcile"], True)
        self.assertIs(policy["evidence_policy"]["payment_instruction_is_not_settlement"], True)


if __name__ == "__main__":
    unittest.main()
