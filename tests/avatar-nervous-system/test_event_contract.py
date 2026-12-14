"""Dependency-free contract tests for W3-6 avatar event fixtures.

Run: python -m unittest discover -s tests/avatar-nervous-system -p "test_*.py" -v
These tests validate the checked-in fixture/envelope invariants. Full JSON Schema
validation and runtime integration tests remain separate acceptance gates.
"""
import json
import pathlib
import unittest
import uuid

ROOT = pathlib.Path(__file__).parent
FIXTURE = ROOT / "fixtures" / "avatar-sensor-events.json"
EVENT_SCHEMA = ROOT.parents[1] / "schemas" / "heavenzfire.event.v1.avatar.schema.json"
GLTF_SCHEMA = ROOT.parents[1] / "schemas" / "HF_avatar_nervous_system.schema.json"


class AvatarEventContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.events = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.event_schema = json.loads(EVENT_SCHEMA.read_text(encoding="utf-8"))
        cls.gltf_schema = json.loads(GLTF_SCHEMA.read_text(encoding="utf-8"))

    def test_schema_documents_parse(self):
        self.assertEqual(cls_schema(self.event_schema), "heavenzfire.event.v1")
        self.assertEqual(self.gltf_schema["properties"]["policies"]["properties"]["agent_actuation"]["const"], False)

    def test_fixture_event_ids_are_unique_uuids(self):
        ids = [event["event_id"] for event in self.events]
        self.assertEqual(len(ids), len(set(ids)))
        for event_id in ids:
            self.assertEqual(str(uuid.UUID(event_id)), event_id)

    def test_common_envelope_and_provenance(self):
        required = {"event_id", "event_type", "schema", "occurred_at", "emitted_at",
                    "source", "subject", "payload", "provenance", "policy"}
        for event in self.events:
            self.assertTrue(required.issubset(event))
            self.assertEqual(event["schema"], "heavenzfire.event.v1")
            self.assertGreaterEqual(event["provenance"]["confidence"], 0)
            self.assertLessEqual(event["provenance"]["confidence"], 1)
            self.assertTrue(event["provenance"]["synthetic"])
            self.assertEqual(event["provenance"]["data_class"], "synthetic")
            self.assertFalse(event["policy"]["export_allowed"])

    def test_warning_channel_has_hard_cap_and_symbolic_label(self):
        warnings = [e for e in self.events if e["event_type"] == "avatar.sensor.warning"]
        self.assertTrue(warnings)
        for event in warnings:
            payload = event["payload"]
            self.assertLessEqual(payload["visual_intensity"], 0.25)
            self.assertGreaterEqual(payload["visual_intensity"], 0)
            self.assertEqual(payload["label"], "System warning (symbolic)")

    def test_temperature_is_categorical_and_bounded_if_index_present(self):
        allowed = {"cool", "neutral", "warm", "hot", "unknown"}
        for event in self.events:
            if event["event_type"] == "avatar.sensor.temperature":
                payload = event["payload"]
                self.assertIn(payload["category"], allowed)
                if "display_index" in payload:
                    self.assertGreaterEqual(payload["display_index"], 0)
                    self.assertLessEqual(payload["display_index"], 1)

    def test_touch_pressure_is_normalized(self):
        for event in self.events:
            if event["event_type"] == "avatar.sensor.touch_pressure":
                pressure = event["payload"]["pressure_index"]
                self.assertGreaterEqual(pressure, 0)
                self.assertLessEqual(pressure, 1)

    def test_gltf_schema_forces_default_deny_and_no_actuation(self):
        policy = self.gltf_schema["properties"]["policies"]["properties"]
        self.assertEqual(policy["default_sensor_permission"]["const"], "deny")
        self.assertIs(policy["automatic_export"]["const"], False)
        self.assertIs(policy["agent_actuation"]["const"], False)
        limits = self.gltf_schema["properties"]["limits"]["properties"]
        self.assertEqual(limits["warning_visual_intensity_cap"]["maximum"], 0.25)


def cls_schema(schema):
    return schema["properties"]["schema"]["const"]


if __name__ == "__main__":
    unittest.main()
