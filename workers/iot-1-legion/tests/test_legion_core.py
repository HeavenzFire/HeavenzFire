import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from legion_core import (
    Decision, DeviceIdentity, Policy, SeraphimWatcher,
    artifact_digest, ternary_gate, verify_ota_manifest,
)


class LegionPolicyTests(unittest.TestCase):
    def setUp(self):
        self.policy = Policy(owner_id="zach-owner")
        self.policy.enroll(DeviceIdentity("sensor-01", "fp-a", "zach-owner"))
        self.policy.mqtt_topic_prefixes["sensor-01"] = ("home/sensor-01",)
        self.policy.coap_resources["sensor-01"] = ("/v1/temperature",)

    def test_unknown_device_denied(self):
        self.assertEqual(self.policy.authorize_message("unknown", "home/x", "publish"), Decision.DENY)

    def test_foreign_owner_cannot_enroll(self):
        with self.assertRaises(PermissionError):
            self.policy.enroll(DeviceIdentity("other", "fp-x", "someone-else"))

    def test_mqtt_prefix_is_segment_safe(self):
        self.assertEqual(self.policy.authorize_message("sensor-01", "home/sensor-01/temp", "publish"), Decision.ALLOW)
        self.assertEqual(self.policy.authorize_message("sensor-01", "home/sensor-010/temp", "publish"), Decision.DENY)

    def test_mqtt_unknown_operation_denied(self):
        self.assertEqual(self.policy.authorize_message("sensor-01", "home/sensor-01", "admin"), Decision.DENY)

    def test_coap_resource_exact_match(self):
        self.assertEqual(self.policy.authorize_resource("sensor-01", "/v1/temperature", "GET"), Decision.ALLOW)
        self.assertEqual(self.policy.authorize_resource("sensor-01", "/v1/admin", "GET"), Decision.DENY)

    def test_egress_default_deny(self):
        self.assertEqual(self.policy.authorize_egress("updates.example.invalid"), Decision.DENY)
        self.policy.egress_allowlist.add("owner-approved-peer")
        self.assertEqual(self.policy.authorize_egress("owner-approved-peer"), Decision.ALLOW)

    def test_revocation_is_immediate(self):
        self.policy.revoke("sensor-01")
        self.assertEqual(self.policy.authorize_resource("sensor-01", "/v1/temperature", "GET"), Decision.DENY)

    def test_federation_default_deny(self):
        self.assertEqual(self.policy.authorize_peer("unlisted"), Decision.DENY)

    def test_ternary_gate_fails_closed(self):
        self.assertEqual(ternary_gate([Decision.ALLOW, Decision.ABSTAIN]), Decision.ABSTAIN)
        self.assertEqual(ternary_gate([Decision.ALLOW, Decision.DENY]), Decision.DENY)
        self.assertEqual(ternary_gate([Decision.ALLOW, Decision.ALLOW]), Decision.ALLOW)
        self.assertEqual(ternary_gate([]), Decision.DENY)


class WatcherTests(unittest.TestCase):
    def test_stale_and_revoked_devices(self):
        watcher = SeraphimWatcher()
        watcher.observe("a", 10)
        watcher.observe("b", 90)
        self.assertEqual(watcher.stale_devices(100, 20), {"a"})
        watcher.revoke("b")
        self.assertNotIn("b", watcher.last_seen)
        watcher.observe("b", 99)
        self.assertNotIn("b", watcher.last_seen)


class OtaTests(unittest.TestCase):
    def test_digest_changes_with_artifact(self):
        self.assertNotEqual(artifact_digest(b"firmware-a"), artifact_digest(b"firmware-b"))

    def test_bad_or_unsigned_manifest_fails_closed(self):
        artifact = b"firmware"
        manifest = {"algorithm": "Ed25519", "artifact_sha256": artifact_digest(artifact),
                    "device_model": "test-board", "version": "1.0.0"}
        self.assertFalse(verify_ota_manifest(manifest, b"bad", b"bad", artifact))


if __name__ == "__main__":
    unittest.main()
