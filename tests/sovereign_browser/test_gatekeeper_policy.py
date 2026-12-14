"""Offline contract tests for the W5-1 Gatekeeper policy scaffold.

Run: python -m unittest discover -s tests/sovereign_browser -v
These tests validate policy data only; they do not prove runtime enforcement.
"""
import json
import unittest
from pathlib import Path

POLICY_PATH = (
    Path(__file__).resolve().parents[2]
    / "config"
    / "sovereign-browser"
    / "gatekeeper-policy.v1.json"
)


class GatekeeperPolicyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.policy = json.loads(POLICY_PATH.read_text(encoding="utf-8"))

    def test_schema_and_default_deny(self):
        self.assertEqual(self.policy["schema"], "heavenzfire.gatekeeper.policy.v1")
        self.assertEqual(self.policy["mode"], "default-deny")

    def test_ternary_decisions_are_fixed(self):
        self.assertEqual(self.policy["decision_values"], {"DENY": -1, "ABSTAIN": 0, "ALLOW": 1})

    def test_product_telemetry_and_remote_code_are_disabled(self):
        self.assertTrue(all(value is False for value in self.policy["telemetry"].values()))
        self.assertFalse(self.policy["updates"]["allow_remote_executable_code"])

    def test_no_wildcard_or_third_party_persistence(self):
        origins = self.policy["origins"]
        self.assertFalse(origins["wildcards_allowed"])
        self.assertEqual(origins["owned_allowlist"], [])
        self.assertEqual(origins["persistent_service_workers"], "owned-origins-only")

    def test_privileged_actions_require_approval_or_are_denied(self):
        caps = self.policy["capabilities"]
        self.assertEqual(caps["shell"], "disabled")
        self.assertEqual(caps["cross_origin_injection"], "deny")
        self.assertEqual(caps["remote_code_execution"], "deny")
        self.assertEqual(caps["click_or_submit"], "fresh-user-approval")
        self.assertEqual(caps["download"], "fresh-user-approval")

    def test_approval_is_bound_and_one_shot(self):
        approvals = self.policy["approvals"]
        self.assertTrue(approvals["high_impact_actions_require_fresh_approval"])
        self.assertTrue(approvals["approval_is_one_shot"])
        self.assertTrue(approvals["approval_binds_exact_action_digest"])
        self.assertFalse(approvals["approval_inherited_after_navigation"])

    def test_ai_profiles_have_no_privileges(self):
        for profile in self.policy["profiles"].values():
            self.assertEqual(profile["privileges"], [])

    def test_ledger_excludes_sensitive_payloads_by_default(self):
        ledger = self.policy["ledger"]
        self.assertEqual(ledger["event_schema"], "heavenzfire.event.v1")
        self.assertTrue(ledger["append_only"])
        self.assertFalse(ledger["store_credentials"])
        self.assertFalse(ledger["store_raw_page_content_by_default"])
        self.assertFalse(ledger["store_raw_prompts_by_default"])


if __name__ == "__main__":
    unittest.main()
