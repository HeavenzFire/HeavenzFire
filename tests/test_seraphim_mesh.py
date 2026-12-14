import json
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from iot.seraphim.seraphim_mesh import (
    ConsentError, HashChainLedger, Reading, ScopeError, SeraphimMesh, WatcherRule,
)


class SeraphimMeshTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ledger_path = Path(self.tmp.name) / "ledger.jsonl"
        self.ledger = HashChainLedger(self.ledger_path)
        self.alerts = []
        self.mesh = SeraphimMesh(
            {"sensor-a": {"local://home/room-1"}},
            self.ledger,
            [
                WatcherRule("device-watch", "device", {"temperature_c": ("gt", 30)}),
                WatcherRule("room-watch", "room", {"air_quality_index": ("gte", 100)}),
                WatcherRule("site-watch", "site", {"motion": ("eq", True)}),
                WatcherRule("system-watch", "system", {"energy_w": ("gt", 2500)}),
            ],
            self.alerts.append,
        )

    def reading(self, sensor="temperature_c", value=31, origin="local://home/room-1", device="sensor-a"):
        return Reading(device, sensor, value, datetime.now(timezone.utc), origin)

    def test_consent_required_and_revocation_enforced(self):
        with self.assertRaises(ConsentError):
            self.mesh.ingest(self.reading())
        self.mesh.grant_consent("sensor-a", "temperature_c")
        self.assertEqual(len(self.mesh.ingest(self.reading())), 1)
        self.mesh.revoke_consent("sensor-a", "temperature_c")
        with self.assertRaises(ConsentError):
            self.mesh.ingest(self.reading())

    def test_origin_and_device_allowlist_is_closed(self):
        self.mesh.grant_consent("sensor-a", "temperature_c")
        with self.assertRaises(ScopeError):
            self.mesh.ingest(self.reading(origin="https://untrusted.invalid"))
        with self.assertRaises(ScopeError):
            self.mesh.grant_consent("other-device", "temperature_c")

    def test_sensor_types_and_thresholds(self):
        cases = [
            ("temperature_c", 31, "device"),
            ("air_quality_index", 100, "room"),
            ("motion", True, "site"),
            ("energy_w", 2501, "system"),
        ]
        for sensor, value, level in cases:
            self.mesh.grant_consent("sensor-a", sensor)
            result = self.mesh.ingest(self.reading(sensor, value))
            self.assertEqual(result[0]["hierarchy_level"], level)

    def test_non_alerting_reading_is_not_written(self):
        self.mesh.grant_consent("sensor-a", "temperature_c")
        self.assertEqual(self.mesh.ingest(self.reading(value=20)), [])
        self.assertFalse(self.ledger_path.exists())

    def test_alert_is_ledgered_and_delivered_locally(self):
        self.mesh.grant_consent("sensor-a", "temperature_c")
        result = self.mesh.ingest(self.reading())
        self.assertEqual(len(result), 1)
        self.assertEqual(len(self.alerts), 1)
        row = json.loads(self.ledger_path.read_text().strip())
        self.assertEqual(row["digest"], result[0]["ledger_digest"])
        self.assertNotIn("origin", row)

    def test_ledger_detects_tampering(self):
        self.ledger.append({"kind": "test", "value": 1})
        self.ledger_path.write_text(self.ledger_path.read_text().replace('"value":1', '"value":2'))
        with self.assertRaises(ValueError):
            HashChainLedger(self.ledger_path)

    def test_invalid_naive_timestamp_and_motion_type_rejected(self):
        self.mesh.grant_consent("sensor-a", "temperature_c")
        bad = Reading("sensor-a", "temperature_c", 1, datetime.now(), "local://home/room-1")
        with self.assertRaises(ValueError):
            self.mesh.ingest(bad)
        self.mesh.grant_consent("sensor-a", "motion")
        with self.assertRaises(ValueError):
            self.mesh.ingest(self.reading("motion", 1))


if __name__ == "__main__":
    unittest.main()
