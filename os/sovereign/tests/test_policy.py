import json
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
POLICY = json.loads((ROOT / "config/host-boundary.json").read_text())


class HostPolicyTests(unittest.TestCase):
    def test_local_only_control_plane(self):
        cp = POLICY["control_plane"]
        self.assertEqual(cp["bind"], "127.0.0.1")
        self.assertFalse(cp["remote_access_default"])
        self.assertTrue(cp["authentication_required"])

    def test_host_security_defaults(self):
        host = POLICY["host"]
        self.assertTrue(host["immutable_image_managed_root"])
        self.assertEqual(host["selinux"], "enforcing")
        self.assertEqual(host["telemetry"], "disabled")
        self.assertEqual(host["ingress_default"], "drop")
        self.assertEqual(host["egress_default"], "not_yet_enforced_requires_nftables_policy")

    def test_workloads_are_unprivileged_by_default(self):
        w = POLICY["workloads"]
        self.assertTrue(w["rootless"])
        self.assertTrue(w["read_only_rootfs"])
        self.assertTrue(w["drop_all_capabilities"])
        self.assertFalse(w["privileged"])
        self.assertFalse(w["host_pid_namespace"])
        self.assertFalse(w["host_network_namespace"])
        self.assertFalse(w["host_ipc_namespace"])

    def test_update_requires_digest_signature_and_provenance(self):
        u = POLICY["updates"]
        self.assertTrue(u["base_image_digest_required"])
        self.assertTrue(u["signature_verification_required"])
        self.assertTrue(u["provenance_required"])
        self.assertTrue(u["retain_known_good_deployment"])
        self.assertFalse(u["automatic_reboot"])

    def test_release_image_reference_requires_sha256_digest(self):
        script = ROOT / "scripts/verify-image-reference.py"
        good = "quay.io/example/os:stable@sha256:" + ("a" * 64)
        bad = "quay.io/example/os:stable"
        self.assertEqual(subprocess.run([sys.executable, str(script), good]).returncode, 0)
        self.assertEqual(subprocess.run([sys.executable, str(script), bad]).returncode, 1)


if __name__ == "__main__":
    unittest.main()
