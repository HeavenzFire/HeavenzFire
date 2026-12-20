"""Executable contract tests for Azazel body-state v1.

These validate data shape and the cross-field interval invariant. They do not
validate clinical meaning, anatomy licensing, GLTF assets, or runtime behavior.
"""
import json
import pathlib
import unittest

from jsonschema import Draft202012Validator, FormatChecker

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCHEMA_PATH = ROOT / "schemas" / "azazel" / "body-state.schema.json"
SCHEMA = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
Draft202012Validator.check_schema(SCHEMA)
VALIDATOR = Draft202012Validator(SCHEMA, format_checker=FormatChecker())


def valid_state():
    return {
        "schemaVersion": "1.0.0",
        "agentId": "agent-demo",
        "embodimentId": "body-demo",
        "modelVersion": "azazel-body-v1",
        "timestamp": "2026-12-19T12:00:00Z",
        "posture": {"poseId": "neutral-standing", "activityLevel": 0.25},
        "physiology": [{
            "field": "heart_rate",
            "value": 72,
            "unit": "beats/min",
            "sourceKind": "observed",
            "sourceRef": "local-observation:demo-001",
            "modelId": "sensor-adapter-v1",
            "timestamp": "2026-12-19T12:00:00Z",
            "uncertainty": {"kind": "interval", "lower": 68, "upper": 76},
            "validationState": "unvalidated"
        }],
        "governance": {
            "purpose": "local demonstration",
            "consentScope": "demo-only",
            "accessClass": "public-demo",
            "retentionClass": "ephemeral",
            "auditEventRef": "local-audit:demo-001"
        }
    }


def validate_state(state):
    errors = list(VALIDATOR.iter_errors(state))
    for index, item in enumerate(state.get("physiology", [])):
        uncertainty = item.get("uncertainty", {})
        if uncertainty.get("kind") == "interval":
            lower, upper = uncertainty.get("lower"), uncertainty.get("upper")
            if isinstance(lower, (int, float)) and isinstance(upper, (int, float)) and lower > upper:
                errors.append(ValueError(f"physiology[{index}].uncertainty.lower must be <= upper"))
    return errors


class BodyStateContractTests(unittest.TestCase):
    def test_schema_is_valid_draft_2020_12(self):
        Draft202012Validator.check_schema(SCHEMA)

    def test_known_good_state_is_accepted(self):
        self.assertEqual(validate_state(valid_state()), [])

    def test_unknown_top_level_field_is_rejected(self):
        state = valid_state()
        state["unreviewedTelemetry"] = True
        self.assertTrue(validate_state(state))

    def test_physiology_requires_provenance(self):
        state = valid_state()
        del state["physiology"][0]["sourceRef"]
        self.assertTrue(validate_state(state))

    def test_interval_requires_both_bounds(self):
        state = valid_state()
        del state["physiology"][0]["uncertainty"]["upper"]
        self.assertTrue(validate_state(state))

    def test_reversed_interval_is_rejected(self):
        state = valid_state()
        state["physiology"][0]["uncertainty"].update(lower=80, upper=70)
        self.assertTrue(validate_state(state))

    def test_standard_deviation_requires_value_and_excludes_interval_bounds(self):
        state = valid_state()
        state["physiology"][0]["uncertainty"] = {"kind": "standard-deviation"}
        self.assertTrue(validate_state(state))
        state["physiology"][0]["uncertainty"] = {
            "kind": "standard-deviation", "standardDeviation": 2, "lower": 1
        }
        self.assertTrue(validate_state(state))

    def test_qualitative_uncertainty_requires_note(self):
        state = valid_state()
        state["physiology"][0]["uncertainty"] = {"kind": "qualitative"}
        self.assertTrue(validate_state(state))

    def test_posture_activity_is_bounded(self):
        state = valid_state()
        state["posture"]["activityLevel"] = 1.01
        self.assertTrue(validate_state(state))

    def test_non_finite_json_constants_are_rejected_at_parse_boundary(self):
        def reject_constant(value):
            raise ValueError(f"non_finite_json_constant:{value}")
        with self.assertRaises(ValueError):
            json.loads('{"value":NaN}', parse_constant=reject_constant)
        with self.assertRaises(ValueError):
            json.loads('{"value":Infinity}', parse_constant=reject_constant)


if __name__ == "__main__":
    unittest.main(verbosity=2)
