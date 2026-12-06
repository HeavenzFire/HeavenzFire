from __future__ import annotations
import copy
import json
import tempfile
import unittest
from pathlib import Path
from tools.deescalation_tabletop import MAX_SCENARIO_BYTES, evaluate_scenario, load_scenario, validate_scenario, write_report_atomic

FIXTURE = Path(__file__).resolve().parents[1] / "programs" / "deescalation-tabletop-v0.1" / "examples" / "synthetic-dialogue.json"


class DeescalationTabletopTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.example = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def scenario(self):
        return copy.deepcopy(self.example)

    def test_fixture_valid_and_ready(self):
        self.assertEqual(validate_scenario(self.example), [])
        self.assertEqual(evaluate_scenario(self.example)["state"], "ready_for_voluntary_dialogue")

    def test_no_or_withdrawal_stops(self):
        for value in ("no", "withdrawn"):
            scenario = self.scenario()
            scenario["participants"][0]["consent"] = value
            self.assertEqual(evaluate_scenario(scenario)["state"], "do_not_start_or_stop")

    def test_immediate_safety_precedes_other_gates(self):
        scenario = self.scenario()
        scenario["immediate_safety_concern_reported"] = True
        scenario["pause_requested"] = True
        scenario["participants"][0]["consent"] = "withdrawn"
        self.assertEqual(evaluate_scenario(scenario)["state"], "suspend_and_handoff")

    def test_out_of_scope_condition_blocks_dialogue(self):
        scenario = self.scenario()
        scenario["out_of_scope_condition_reported"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "out_of_scope_handoff")

    def test_pause_stops_session(self):
        scenario = self.scenario()
        scenario["pause_requested"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "paused")

    def test_resume_requires_fresh_consent_from_everyone(self):
        scenario = self.scenario()
        scenario["resuming_after_pause"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "paused")
        scenario["participants"][0]["fresh_consent_after_pause"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "paused")
        scenario["participants"][1]["fresh_consent_after_pause"] = True
        self.assertEqual(evaluate_scenario(scenario)["state"], "ready_for_voluntary_dialogue")

    def test_identifiers_must_be_opaque_synthetic_tokens(self):
        for key, bad in (("scenario_id", "Zachary-Hulse"),):
            scenario = self.scenario()
            scenario[key] = bad
            self.assertTrue(validate_scenario(scenario))
        scenario = self.scenario()
        scenario["participants"][0]["participant_id"] = "synthetic-zachary-hulse"
        self.assertTrue(validate_scenario(scenario))

    def test_invalid_consent_and_unknown_fields_rejected(self):
        scenario = self.scenario()
        scenario["participants"][0]["consent"] = {"unexpected": "object"}
        self.assertTrue(validate_scenario(scenario))
        scenario = self.scenario()
        scenario["risk_score"] = 0
        self.assertTrue(validate_scenario(scenario))

    def test_missing_facilitator_and_support_gates(self):
        scenario = self.scenario()
        scenario["facilitator_present"] = False
        self.assertEqual(evaluate_scenario(scenario)["state"], "not_ready")
        scenario = self.scenario()
        scenario["trained_support_available"] = False
        self.assertEqual(evaluate_scenario(scenario)["state"], "limited_support")

    def test_output_never_scores_or_contacts(self):
        report = evaluate_scenario(self.example)
        self.assertTrue(report["human_decision_required"])
        self.assertFalse(report["automated_contact"])
        self.assertIsNone(report["person_risk_score"])

    def test_non_synthetic_and_invalid_boolean_rejected(self):
        scenario = self.scenario()
        scenario["synthetic"] = False
        self.assertTrue(validate_scenario(scenario))
        scenario = self.scenario()
        scenario["pause_requested"] = "yes"
        with self.assertRaises(ValueError):
            evaluate_scenario(scenario)

    def test_oversized_and_deep_json_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "large.json"
            path.write_bytes(b" " * (MAX_SCENARIO_BYTES + 1))
            with self.assertRaisesRegex(ValueError, "byte limit"):
                load_scenario(path)
            path.write_text("[" * 1500 + "0" + "]" * 1500, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "nesting"):
                load_scenario(path)

    def test_output_cannot_overwrite_input(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            path.write_text("keep", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "must differ"):
                write_report_atomic(path, "report", path)
            self.assertEqual(path.read_text(encoding="utf-8"), "keep")

    def test_report_uses_atomic_replace_and_preserves_input(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, output = root / "scenario.json", root / "report.json"
            source.write_text("scenario", encoding="utf-8")
            output.write_text("old", encoding="utf-8")
            write_report_atomic(output, '{"ok": true}\n', source)
            self.assertEqual(output.read_text(encoding="utf-8"), '{"ok": true}\n')
            self.assertEqual(source.read_text(encoding="utf-8"), "scenario")
            self.assertEqual(sorted(p.name for p in root.iterdir()), ["report.json", "scenario.json"])


if __name__ == "__main__":
    unittest.main()
