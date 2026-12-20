"""Executable contract and hostile-input tests for Azazel body-state v1."""
import json
import pathlib
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPOSITORY_ROOT / "src"))

from azazel.body_state import (  # noqa: E402
    BodyStateInputError,
    MAX_BODY_STATE_BYTES,
    parse_body_state,
    validate_body_state,
)

SCHEMA_PATH = REPOSITORY_ROOT / "schemas" / "azazel" / "body-state.schema.json"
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
        self.assertEqual(validate_body_state(valid_state()), valid_state())

    def test_unknown_top_level_field_is_rejected(self):
        state = valid_state()
        state["unreviewedTelemetry"] = True
        self.assertTrue(validate_state(state))
        with self.assertRaises(BodyStateInputError):
            validate_body_state(state)

    def test_physiology_requires_provenance(self):
        state = valid_state()
        del state["physiology"][0]["sourceRef"]
        self.assertTrue(validate_state(state))
        with self.assertRaises(BodyStateInputError):
            validate_body_state(state)

    def test_interval_requires_both_bounds(self):
        state = valid_state()
        del state["physiology"][0]["uncertainty"]["upper"]
        self.assertTrue(validate_state(state))
        with self.assertRaises(BodyStateInputError):
            validate_body_state(state)

    def test_reversed_interval_is_rejected(self):
        state = valid_state()
        state["physiology"][0]["uncertainty"].update(lower=80, upper=70)
        self.assertTrue(validate_state(state))
        with self.assertRaisesRegex(BodyStateInputError, "must_be_lte_upper"):
            validate_body_state(state)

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

    def test_parser_accepts_utf8_bytes_and_text(self):
        payload = json.dumps(valid_state(), separators=(",", ":"))
        self.assertEqual(parse_body_state(payload), valid_state())
        self.assertEqual(parse_body_state(payload.encode("utf-8")), valid_state())

    def test_parser_rejects_duplicate_object_keys(self):
        with self.assertRaisesRegex(BodyStateInputError, "duplicate_json_key"):
            parse_body_state('{"schemaVersion":"1.0.0","schemaVersion":"1.0.0"}')

    def test_parser_rejects_non_finite_json_constants(self):
        with self.assertRaisesRegex(BodyStateInputError, "non_finite_json_constant"):
            parse_body_state('{"value":NaN}')
        with self.assertRaisesRegex(BodyStateInputError, "non_finite_json_constant"):
            parse_body_state('{"value":Infinity}')

    def test_parser_rejects_oversized_payload_before_decoding(self):
        with self.assertRaisesRegex(BodyStateInputError, "payload_too_large"):
            parse_body_state(b" " * (MAX_BODY_STATE_BYTES + 1))

    def test_parser_rejects_invalid_utf8_and_invalid_json(self):
        with self.assertRaisesRegex(BodyStateInputError, "invalid_json"):
            parse_body_state(b"\xff")
        with self.assertRaisesRegex(BodyStateInputError, "invalid_json"):
            parse_body_state(b"{")

    def test_parser_rejects_deeply_nested_json(self):
        payload = ("[" * 2_000 + "]" * 2_000)
        with self.assertRaisesRegex(BodyStateInputError, "invalid_json"):
            parse_body_state(payload)

    def test_parser_rejects_non_object_root(self):
        with self.assertRaisesRegex(BodyStateInputError, "root_must_be_object"):
            parse_body_state("[]")

    def test_schema_array_limits_are_enforced(self):
        state = valid_state()
        state["physiology"] = [dict(state["physiology"][0]) for _ in range(129)]
        with self.assertRaises(BodyStateInputError):
            validate_body_state(state)

    def test_malformed_physiology_entries_fail_closed(self):
        state = valid_state()
        state["physiology"] = ["not-an-object"]
        with self.assertRaises(BodyStateInputError):
            validate_body_state(state)


if __name__ == "__main__":
    unittest.main(verbosity=2)
