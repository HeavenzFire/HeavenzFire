from __future__ import annotations
import copy
import json
from pathlib import Path
import unittest
from tools.deescalation_tabletop import evaluate_scenario, validate_scenario

FIXTURE = Path(__file__).resolve().parents[1] / "programs" / "deescalation-tabletop-v0.1" / "examples" / "synthetic-dialogue.json"


class DeescalationTabletopTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.example = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def test_synthetic_fixture_is_valid(self):
        self.assertEqual(validate_scenario(self.example), [])

    def test_all_yes_with_facilitator_and_support_is_ready(self):
        report = evaluate_scenario(self.example)
        self.assertEqual(report["state"], "ready_for_voluntary_dialogue")
        self.assertTrue(report["human_decision_required"])

    def test_no_consent_prevents_session(self):
        scenario = copy.deepcopy(self.example)
        scenario["participants"][1]["consent"] = "no"
        self.assertEqual(evaluate_scenario(scenario)["state"], "do_not_start_or_stop")

    def test_withdrawal_stops_session_without_explanation(self):
        scenario = copy.deepcopy(self.example)
        scenario["participants"][0]["consent"] = "withdrawn"
        report = evaluate_scenario(scenario)
        self.assertEqual(report["state"], "do_not_start_or_stop")
        self.assertTrue(any("without pressure" in item for item in report["actions"]))

    def test_reported_safety_concern_suspends_dialogue(self):
        scenario = copy.deepcopy(self.example)
        scenario["immediate_safety_concern_reported"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "suspend_and_handoff")

    def test_safety_gate_precedes_consent_and_pause(self):
        scenario = copy.deepcopy(self.example)
        scenario["immediate_safety_concern_reported"] = True
        scenario["pause_requested"] = True
        scenario["participants"][0]["consent"] = "withdrawn"
        self.assertEqual(evaluate_scenario(scenario)["state"], "suspend_and_handoff")

    def test_pause_requires_fresh_consent_before_resume(self):
        scenario = copy.deepcopy(self.example)
        scenario["pause_requested"] = True
        report = evaluate_scenario(scenario)
        self.assertEqual(report["state"], "paused")
        self.assertTrue(any("confirms consent again" in item for item in report["actions"]))

    def test_missing_facilitator_blocks_session(self):
        scenario = copy.deepcopy(self.example)
        scenario["facilitator_present"] = False
        self.assertEqual(evaluate_scenario(scenario)["state"], "not_ready")

    def test_missing_trained_support_limits_exercise(self):
        scenario = copy.deepcopy(self.example)
        scenario["trained_support_available"] = False
        self.assertEqual(evaluate_scenario(scenario)["state"], "limited_support")

    def test_non_synthetic_input_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["synthetic"] = False
        self.assertTrue(any("synthetic=true" in error for error in validate_scenario(scenario)))

    def test_real_person_identifier_is_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["participants"][0]["participant_id"] = "zachary"
        self.assertTrue(any("synthetic identifier" in error for error in validate_scenario(scenario)))

    def test_unhashable_consent_value_is_rejected_cleanly(self):
        scenario = copy.deepcopy(self.example)
        scenario["participants"][0]["consent"] = {"unexpected": "object"}
        self.assertTrue(any(".consent" in error for error in validate_scenario(scenario)))

    def test_unknown_fields_are_rejected(self):
        scenario = copy.deepcopy(self.example)
        scenario["risk_score"] = 0
        self.assertTrue(any("unknown fields" in error for error in validate_scenario(scenario)))

    def test_output_never_scores_or_contacts_people(self):
        report = evaluate_scenario(self.example)
        self.assertIsNone(report["person_risk_score"])
        self.assertFalse(report["automated_contact"])
        self.assertNotIn("probability", report)
        self.assertNotIn("dispatch", report)

    def test_invalid_scenario_cannot_run(self):
        scenario = copy.deepcopy(self.example)
        scenario["pause_requested"] = "yes"
        with self.assertRaises(ValueError):
            evaluate_scenario(scenario)


if __name__ == "__main__":
    unittest.main()
