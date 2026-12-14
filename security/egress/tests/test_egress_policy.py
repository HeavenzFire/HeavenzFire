import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
POLICY = json.loads((ROOT / "policy.json").read_text(encoding="utf-8"))
DNS = json.loads((ROOT / "gatekeeper-dns.json").read_text(encoding="utf-8"))
NFT = (ROOT / "nftables.conf").read_text(encoding="utf-8")


class EgressPolicyTests(unittest.TestCase):
    def test_default_deny_and_empty_initial_allowlists(self):
        self.assertEqual(POLICY["default_action"], "deny")
        self.assertEqual(POLICY["allowed_origins"], [])
        self.assertEqual(POLICY["allowed_destination_cidrs"], [])
        self.assertEqual(POLICY["iot_segmentation"]["default_forward_action"], "deny")

    def test_telemetry_is_disabled_everywhere(self):
        self.assertFalse(POLICY["telemetry"]["enabled"])
        self.assertFalse(POLICY["telemetry"]["export_events"])
        self.assertEqual(POLICY["telemetry"]["remote_log_sinks"], [])
        self.assertFalse(DNS["privacy"]["telemetry"])
        self.assertFalse(DNS["privacy"]["remote_reporting"])
        self.assertFalse(DNS["privacy"]["query_logging"])

    def test_dns_fails_closed_without_public_fallback(self):
        self.assertEqual(DNS["unknown_domain_action"], "REFUSE")
        self.assertEqual(DNS["upstream_policy"], "explicit-owner-configured-only")
        self.assertEqual(DNS["upstream"], [])
        self.assertTrue(POLICY["dns"]["block_external_udp_tcp_53"])
        self.assertTrue(POLICY["dns"]["block_external_tcp_853"])

    def test_origin_entries_are_exact_not_wildcards(self):
        for origin in POLICY["allowed_origins"]:
            self.assertIsInstance(origin, str)
            self.assertTrue(origin and origin == origin.strip())
            self.assertFalse(origin.startswith("*."))
            self.assertFalse("*" in origin)
            self.assertFalse(origin.startswith("."))
            self.assertNotIn("/", origin)
            self.assertNotIn(":", origin)

    def test_iot_cannot_initiate_to_trusted_lan(self):
        self.assertEqual(POLICY["iot_segmentation"]["iot_to_lan"], "deny")
        self.assertTrue(POLICY["iot_segmentation"]["client_isolation"])

    def test_firewall_has_default_drop_on_all_hooks(self):
        for hook in ("input", "output", "forward"):
            self.assertRegex(NFT, rf"chain {hook}\s*\{{[^}}]*policy drop;", re.S)

    def test_firewall_has_no_unrestricted_accept_rule(self):
        for line in NFT.splitlines():
            stripped = line.strip()
            if stripped.endswith("accept") and not stripped.startswith("#"):
                self.assertNotEqual(stripped, "accept")

    def test_firewall_blocks_external_dns_and_dot(self):
        self.assertIn("udp dport 53 drop", NFT)
        self.assertIn("tcp dport { 53, 853 } drop", NFT)
        self.assertIn("ip daddr @egress4_allow accept", NFT)
        self.assertIn("ip6 daddr @egress6_allow accept", NFT)

    def test_policy_requires_owner_approval_and_recovery(self):
        self.assertTrue(POLICY["change_control"]["require_owner_approval"])
        self.assertTrue(POLICY["change_control"]["require_out_of_band_recovery"])
        self.assertTrue(POLICY["change_control"]["never_modify_main"])


if __name__ == "__main__":
    unittest.main()
