import json
import unittest
from pathlib import Path
from security.iot9.verify_policy import validate_firmware_manifest, validate_policy

ROOT = Path(__file__).resolve().parents[1]
BASE = json.loads((ROOT / "network-policy.json").read_text(encoding="utf-8"))


def manifest():
    return {
        "asset_alias": "owned-sensor-01", "vendor": "Example Vendor",
        "product": "Example Sensor", "hardware_revision": "rev-a", "version": "1.2.3",
        "sha256": "a" * 64,
        "provenance": {"source_type": "vendor_official",
                       "source_reference": "owner-record:source-001",
                       "independently_confirmed": True},
        "signature": {"algorithm": "Ed25519", "key_fingerprint": "TEST-FINGERPRINT",
                      "verification_result": "verified", "verifier": "offline-verifier 1.0"},
        "rollback": {"protection_supported": True, "minimum_version": "1.0.0", "verified": True},
        "audit_status": "approved_for_owner_review"
    }


def flow(**overrides):
    value = {"source_zone": "Z-IOT", "destination_zone": "Z-CORE",
             "protocol": "tcp", "destination_port": 8883,
             "transport_security": "tls", "purpose": "local broker",
             "owner_approved": True, "expires": "2027-01-01"}
    value.update(overrides)
    return value


class NetworkPolicyTests(unittest.TestCase):
    def test_baseline_valid_and_allowlist_empty(self):
        self.assertEqual(validate_policy(BASE), [])
        self.assertEqual(BASE["allowed_flows"], [])

    def test_non_object_policy_rejected(self):
        self.assertTrue(validate_policy([]))

    def test_every_default_deny_is_required(self):
        for field in ("default_action", "inbound_default", "inter_zone_default",
                      "outbound_default", "wan_egress"):
            policy = json.loads(json.dumps(BASE))
            policy[field] = "allow"
            with self.subTest(field=field):
                self.assertTrue(validate_policy(policy))

    def test_wildcard_destination_rejected(self):
        policy = json.loads(json.dumps(BASE))
        policy["wildcard_destinations"] = True
        self.assertTrue(validate_policy(policy))

    def test_malformed_zone_id_rejected_without_crash(self):
        policy = json.loads(json.dumps(BASE))
        policy["zones"][0]["id"] = []
        self.assertTrue(validate_policy(policy))

    def test_unknown_zone_rejected(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(destination_zone="Z-UNKNOWN")]
        self.assertTrue(any("unknown zone" in e for e in validate_policy(policy)))

    def test_unhashable_protocol_rejected_without_crash(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(protocol=[])]
        self.assertTrue(validate_policy(policy))

    def test_owner_approval_required(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(owner_approved=False)]
        self.assertTrue(any("owner approval" in e for e in validate_policy(policy)))

    def test_wildcard_port_rejected(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(destination_port="any")]
        self.assertTrue(any("exact port" in e for e in validate_policy(policy)))

    def test_unauthenticated_flow_rejected(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(transport_security="none")]
        self.assertTrue(any("authenticated transport" in e for e in validate_policy(policy)))

    def test_embedded_destination_rejected(self):
        policy = json.loads(json.dumps(BASE))
        policy["allowed_flows"] = [flow(destination_ip="203.0.113.10")]
        self.assertTrue(validate_policy(policy))


class FirmwareManifestTests(unittest.TestCase):
    def test_valid_manifest(self):
        self.assertEqual(validate_firmware_manifest(manifest()), [])

    def test_non_object_manifest_rejected(self):
        self.assertTrue(validate_firmware_manifest([]))

    def test_invalid_hash_rejected(self):
        item = manifest()
        item["sha256"] = "not-a-hash"
        self.assertTrue(any("sha256" in e for e in validate_firmware_manifest(item)))

    def test_unverified_signature_rejected(self):
        item = manifest()
        item["signature"]["verification_result"] = "not_checked"
        self.assertTrue(any("not verified" in e for e in validate_firmware_manifest(item)))

    def test_unconfirmed_provenance_rejected(self):
        item = manifest()
        item["provenance"]["independently_confirmed"] = False
        self.assertTrue(any("independently confirmed" in e for e in validate_firmware_manifest(item)))

    def test_unverified_rollback_rejected(self):
        item = manifest()
        item["rollback"]["verified"] = False
        self.assertTrue(any("rollback protection" in e for e in validate_firmware_manifest(item)))

    def test_unhashable_enum_rejected_without_crash(self):
        item = manifest()
        item["provenance"]["source_type"] = []
        self.assertTrue(validate_firmware_manifest(item))

    def test_empty_asset_field_rejected(self):
        item = manifest()
        item["vendor"] = ""
        self.assertTrue(any("vendor" in e for e in validate_firmware_manifest(item)))

    def test_extra_secret_field_rejected(self):
        item = manifest()
        item["private_key"] = "never-commit"
        self.assertTrue(any("exactly" in e for e in validate_firmware_manifest(item)))


if __name__ == "__main__":
    unittest.main()
