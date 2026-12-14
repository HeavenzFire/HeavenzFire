import json
import pathlib
import unittest

POLICY_PATH = pathlib.Path(__file__).parents[1] / "policies" / "zero-trust-baseline.json"

class SecurityBaselineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.policy = json.loads(POLICY_PATH.read_text(encoding="utf-8"))

    def test_ternary_policy_fails_closed(self):
        decision = self.policy["decision_model"]
        self.assertEqual(decision["default_decision"], decision["deny"])
        self.assertFalse(decision["model_may_authorize"])
        self.assertEqual((decision["deny"], decision["abstain"], decision["allow"]), (-1, 0, 1))

    def test_control_plane_is_loopback_only_by_default(self):
        cp = self.policy["control_plane"]
        self.assertEqual(cp["host"], "127.0.0.1")
        self.assertFalse(cp["default_bind_all_interfaces"])
        self.assertTrue(cp["require_client_auth"])
        self.assertFalse(cp["cors_wildcard"])

    def test_worker_has_no_ambient_host_authority(self):
        box = self.policy["worker_sandbox"]
        for key in ("rootless", "read_only_root", "ephemeral_scratch"):
            self.assertTrue(box[key], key)
        for key in ("host_network", "host_pid", "docker_socket", "host_mounts", "secrets_in_general_worker"):
            self.assertFalse(box[key], key)
        self.assertEqual(box["outbound_network_default"], "deny")

    def test_supply_chain_requires_integrity_evidence(self):
        chain = self.policy["supply_chain"]
        for key in ("dependency_pinning", "actions_pinned_to_full_sha", "sbom_required_for_release",
                    "artifact_signature_required", "hash_verification_required", "secret_scan_required"):
            self.assertTrue(chain[key], key)

    def test_privacy_and_hybrid_result_controls(self):
        telemetry = self.policy["telemetry"]
        self.assertFalse(telemetry["default_enabled"])
        self.assertEqual(telemetry["external_egress_default"], "deny")
        hybrid = self.policy["hybrid_compute"]
        self.assertTrue(hybrid["quantum_provider_is_external_trust_zone"])
        self.assertTrue(hybrid["classical_verification_for_critical_outputs"])
        self.assertIn("not_claimed_deployed", hybrid["post_quantum_status"])

if __name__ == "__main__":
    unittest.main()
