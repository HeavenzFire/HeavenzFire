import json
import os
import tempfile
import unittest
from pathlib import Path
from support.helpdesk.store import TicketStore
from support.helpdesk.diagnostics import build_bundle, redact_text, write_bundle

class TicketStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "tickets.jsonl"
        self.store = TicketStore(self.path)
    def tearDown(self):
        self.temp.cleanup()
    def test_create_and_list(self):
        item = self.store.create("Printer offline", "Desk printer is not responding")
        self.assertEqual(item["ticket_id"], "HF-000001")
        self.assertEqual(self.store.tickets()["HF-000001"]["status"], "open")
    def test_append_only_history(self):
        self.store.create("A", "B")
        self.store.update("HF-000001", status="in_progress", note="Investigating")
        self.assertEqual(len(self.store.events()), 2)
        self.assertEqual(self.store.tickets()["HF-000001"]["status"], "in_progress")
    def test_invalid_status_rejected(self):
        self.store.create("A", "B")
        with self.assertRaises(ValueError):
            self.store.update("HF-000001", status="pwned")
    def test_invalid_priority_rejected(self):
        with self.assertRaises(ValueError):
            self.store.create("A", "B", priority="critical-ish")
    def test_missing_ticket_rejected(self):
        with self.assertRaises(KeyError):
            self.store.update("HF-999999", status="closed")
    def test_empty_title_rejected(self):
        with self.assertRaises(ValueError):
            self.store.create(" ", "description")
    def test_oversized_description_rejected(self):
        with self.assertRaises(ValueError):
            self.store.create("A", "x" * 4001)
    def test_empty_update_rejected(self):
        self.store.create("A", "B")
        with self.assertRaises(ValueError):
            self.store.update("HF-000001")
    def test_export_private_permissions(self):
        self.store.create("A", "B")
        target = self.store.export(Path(self.temp.name) / "export.json")
        self.assertEqual(json.loads(target.read_text())["schema"], "heavenzfire.helpdesk.v1")
        self.assertEqual(target.stat().st_mode & 0o777, 0o600)
    def test_corrupt_jsonl_rejected(self):
        self.path.write_text("{bad json}\n")
        with self.assertRaises(ValueError):
            self.store.events()
    def test_symlink_store_rejected(self):
        other = Path(self.temp.name) / "other"
        other.write_text("")
        link = Path(self.temp.name) / "link"
        link.symlink_to(other)
        with self.assertRaises(ValueError):
            TicketStore(link)

class DiagnosticsTests(unittest.TestCase):
    def test_redacts_bearer(self):
        self.assertNotIn("abc123", redact_text("Authorization: Bearer abc123"))
    def test_redacts_api_key(self):
        self.assertNotIn("secretvalue", redact_text("api_key=secretvalue"))
    def test_redacts_password(self):
        self.assertNotIn("hunter2", redact_text("password=hunter2"))
    def test_redacts_private_key_block(self):
        value = "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----"
        self.assertNotIn("abc", redact_text(value))
    def test_redacts_url_credentials(self):
        self.assertNotIn("pass", redact_text("https://user:pass@example.test/path"))
    def test_bundle_does_not_export_env_values(self):
        os.environ["HF_Q18_TEST_SECRET"] = "should-never-appear"
        try:
            bundle = build_bundle(include_process_env=True)
            self.assertNotIn("should-never-appear", json.dumps(bundle))
        finally:
            os.environ.pop("HF_Q18_TEST_SECRET", None)
    def test_operator_notes_are_redacted(self):
        bundle = build_bundle(extra_text="token=topsecret")
        self.assertNotIn("topsecret", json.dumps(bundle))
    def test_diagnostic_file_private(self):
        with tempfile.TemporaryDirectory() as directory:
            target = write_bundle(build_bundle(), Path(directory) / "diag.json")
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
    def test_diagnostics_no_network_claim(self):
        bundle = build_bundle()
        self.assertEqual(bundle["privacy"]["network_requests"], 0)
        self.assertFalse(bundle["privacy"]["automatic_upload"])

if __name__ == "__main__":
    unittest.main()
