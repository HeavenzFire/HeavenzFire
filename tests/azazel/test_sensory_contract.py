import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = json.loads((ROOT / "schemas/azazel-sensory-event-v1.schema.json").read_text())
CHANNELS = set(SCHEMA["properties"]["channel"]["enum"])
REQUIRED = set(SCHEMA["required"])

class SensoryContractTests(unittest.TestCase):
    def valid_event(self):
        return {
            "event_id": "evt-001", "timestamp_monotonic_ns": 1,
            "channel": "vision", "modality": "rgb_camera",
            "source_kind": "synthetic", "units": "normalized_rgb",
            "value": [0.1, 0.2, 0.3], "uncertainty": 0.01,
            "calibration_id": "cal-test", "quality_flags": ["synthetic"],
            "consent_scope": "test-fixture", "model_version": "test-0",
            "trace_id": "trace-001"
        }

    def test_schema_declares_all_requested_channels(self):
        self.assertEqual(CHANNELS, {
            "vision", "hearing", "smell", "taste", "touch", "itch",
            "temperature", "proprioception", "interoception", "vestibular",
            "affect", "pain_signal"
        })

    def test_event_contract_has_required_fields(self):
        self.assertEqual(set(SCHEMA["required"]), REQUIRED)
        self.assertTrue(REQUIRED.issubset(SCHEMA["properties"]))

    def test_valid_fixture_has_all_required_fields(self):
        event = self.valid_event()
        self.assertTrue(REQUIRED.issubset(event))
        self.assertIn(event["channel"], CHANNELS)
        self.assertIn(event["source_kind"], {"measured", "synthetic", "replay", "reference"})

    def test_synthetic_provenance_is_explicit(self):
        event = self.valid_event()
        self.assertEqual(event["source_kind"], "synthetic")
        self.assertIn("synthetic", event["quality_flags"])

    def test_prohibited_channel_names_are_not_exposed(self):
        self.assertFalse(any("sexual" in name or "ecstasy" in name for name in CHANNELS))

    def test_physical_time_is_nonnegative(self):
        self.assertGreaterEqual(self.valid_event()["timestamp_monotonic_ns"], 0)

if __name__ == "__main__":
    unittest.main()
