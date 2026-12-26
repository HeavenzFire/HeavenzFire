import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORKER = (ROOT / "scripts" / "permanent-service-arms.mjs").read_text(encoding="utf-8")
WORKFLOW = (ROOT / ".github" / "workflows" / "permanent-finish-service-arms.yml").read_text(encoding="utf-8")
DOCS = (ROOT / "docs" / "PERMANENT-FINISH-SERVICE-ARMS.md").read_text(encoding="utf-8")

class PermanentServiceArmContractTests(unittest.TestCase):
    def test_all_six_bounded_arms_are_registered(self):
        for arm in ("integration", "workflow", "dots", "pediatric", "security", "ledger"):
            self.assertIn(arm + ":", WORKER)

    def test_each_arm_declares_all_required_contract_fields(self):
        for field in ("owner", "schedule", "killCriteria", "evidence", "failClosed", "operation"):
            self.assertIn(field, WORKER)

    def test_workflow_is_daily_serialized_and_self_hosted_only(self):
        self.assertIn("cron: '41 3 * * *'", WORKFLOW)
        self.assertIn("runs-on: [self-hosted, linux, x64]", WORKFLOW)
        self.assertIn("max-parallel: 1", WORKFLOW)
        self.assertIn("timeout-minutes: 12", WORKFLOW)
        self.assertNotIn("ubuntu-latest", WORKFLOW)

    def test_pediatric_execution_and_external_effect_switches_are_off(self):
        config = json.loads((ROOT / "pediatric-oncology-fund" / "config.texas-pilot.example.json").read_text())
        decisions = json.loads((ROOT / "pediatric-oncology-fund" / "decision-register.json").read_text())
        self.assertFalse(config["program"]["service_enabled"])
        self.assertFalse(config["payment"]["execution_enabled"])
        self.assertFalse(config["governance"]["external_contact_enabled"])
        self.assertFalse(config["governance"]["public_communications_enabled"])
        self.assertFalse(decisions["service_enabled"])
        self.assertFalse(decisions["payment_execution_enabled"])
        self.assertFalse(decisions["external_contact_enabled"])
        self.assertFalse(decisions["public_communications_enabled"])

    def test_workflow_has_read_only_repository_permissions(self):
        self.assertIn("permissions:\n  contents: read", WORKFLOW)
        self.assertNotIn("contents: write", WORKFLOW)
        self.assertNotIn("secrets.", WORKFLOW)

    def test_worker_does_not_implement_outbound_telemetry_or_payment(self):
        for marker in ("fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "paymentSession", "stripe"):
            self.assertNotIn(marker, WORKER)

    def test_evidence_retention_is_bounded_and_dots_cron_is_not_claimed_as_a_run(self):
        self.assertIn("retention-days: 14", WORKFLOW)
        self.assertIn("configuration only", DOCS)
        self.assertIn("not a completed scheduled run", DOCS)

    def test_worker_documentation_contains_owner_schedule_kill_evidence_and_fail_closed(self):
        for marker in ("Owner", "Schedule/trigger", "Kill criteria", "Evidence", "Fail closed", "self-hosted"):
            self.assertIn(marker, DOCS)

if __name__ == "__main__":
    unittest.main()
