import json
import os
import stat
import sqlite3
import tempfile
import unittest
from pathlib import Path

from umbrella_protection_ledger.ledger import (
    DuplicateBeneficiary, LedgerError, ProtectionLedger, make_dedupe_token,
)

SECRET = b"synthetic-test-only-secret-material-32-bytes"
def token(label: str) -> str:
    return make_dedupe_token(SECRET, label.encode("utf-8"))

class ProtectionLedgerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = Path(self.temp.name) / "ledger.sqlite3"
        self.ledger = ProtectionLedger(self.db)

    def tearDown(self):
        self.temp.cleanup()

    def register(self, label="subject-001", **kwargs):
        defaults = {
            "dedupe_token": token(label),
            "workstream": "missing_children",
            "beneficiary_kind": "direct",
        }
        defaults.update(kwargs)
        return self.ledger.register(**defaults)

    @unittest.skipIf(os.name == "nt", "Windows ACL verification requires host-specific inspection")
    def test_database_file_is_owner_only_on_posix(self):
        mode = stat.S_IMODE(self.db.stat().st_mode)
        self.assertEqual(mode & 0o077, 0)

    def test_new_record_is_not_counted_as_protected(self):
        self.register()
        totals = self.ledger.aggregates()["direct"]
        self.assertEqual(totals["identified"], 1)
        self.assertEqual(totals["active_protection"], 0)
        self.assertEqual(totals["verified_outcomes"], 0)

    def test_active_protection_requires_every_gate(self):
        subject = self.register(
            eligibility="verified", consent="active", consent_ref="consent.synthetic.001",
            coverage="active", service_ref="svc.synthetic.001", evidence_ref="ev.synthetic.001",
        )
        self.assertEqual(self.ledger.aggregates()["direct"]["active_protection"], 1)
        self.ledger.update(subject, evidence_ref=None)
        self.assertEqual(self.ledger.aggregates()["direct"]["active_protection"], 0)

    def test_active_consent_without_consent_evidence_is_rejected(self):
        with self.assertRaises(LedgerError):
            self.register(eligibility="verified", consent="active", coverage="active",
                          service_ref="svc.no-consent-proof", evidence_ref="ev.no-consent-proof")

    def test_consent_withdrawal_removes_record_from_active_count(self):
        subject = self.register(
            eligibility="verified", consent="active", consent_ref="consent.1",
            coverage="active", service_ref="svc.1", evidence_ref="ev.1",
        )
        self.ledger.update(subject, consent="withdrawn", consent_ref="consent.withdrawal.1")
        self.assertEqual(self.ledger.aggregates()["direct"]["active_protection"], 0)
        self.assertEqual(self.ledger.aggregates()["direct"]["consented"], 0)
        with sqlite3.connect(self.db) as connection:
            event_type, payload = connection.execute(
                "SELECT event_type,payload_json FROM audit_events ORDER BY sequence DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(event_type, "consent_status_changed")
        self.assertEqual(json.loads(payload)["consent"], "withdrawn")

    def test_duplicate_subject_token_in_same_workstream_is_rejected(self):
        self.register()
        with self.assertRaises(DuplicateBeneficiary):
            self.register()

    def test_same_subject_across_workstreams_is_deduplicated_in_all_scope(self):
        shared = token("same-synthetic-person")
        self.ledger.register(dedupe_token=shared, workstream="missing_children",
                             beneficiary_kind="direct")
        self.ledger.register(dedupe_token=shared, workstream="digital_independence",
                             beneficiary_kind="direct")
        self.assertEqual(self.ledger.aggregates()["direct"]["identified"], 1)
        self.assertEqual(self.ledger.aggregates("missing_children")["direct"]["identified"], 1)
        self.assertEqual(self.ledger.aggregates("digital_independence")["direct"]["identified"], 1)

    def test_direct_and_indirect_are_separate_and_not_added(self):
        self.register("direct")
        self.register("indirect", beneficiary_kind="indirect")
        totals = self.ledger.aggregates()
        self.assertEqual(totals["direct"]["identified"], 1)
        self.assertEqual(totals["indirect"]["identified"], 1)
        self.assertIn("may overlap", totals["warning"])

    def test_verified_outcome_is_separate_from_active_coverage(self):
        self.register(outcome="verified", evidence_ref="ev.outcome.1")
        totals = self.ledger.aggregates()["direct"]
        self.assertEqual(totals["active_protection"], 0)
        self.assertEqual(totals["verified_outcomes"], 1)

    def test_invalid_or_non_opaque_token_is_rejected(self):
        with self.assertRaises(LedgerError):
            self.register(dedupe_token="person@example.com")
        with self.assertRaises(LedgerError):
            make_dedupe_token(b"short", b"synthetic")

    def test_personal_data_like_references_are_rejected(self):
        with self.assertRaises(LedgerError):
            self.register(service_ref="person@example.com")
        with self.assertRaises(LedgerError):
            self.register(evidence_ref="123 Main Street")

    def test_reference_fields_require_domain_prefixes(self):
        with self.assertRaises(LedgerError):
            self.register(consent="active", consent_ref="person-name")
        with self.assertRaises(LedgerError):
            self.register(service_ref="service-1")
        with self.assertRaises(LedgerError):
            self.register(evidence_ref="evidence-1")

    def test_consent_transition_requires_new_evidence_reference(self):
        subject = self.register()
        with self.assertRaises(LedgerError):
            self.ledger.update(subject, consent="withdrawn")

    def test_invalid_status_and_workstream_are_rejected(self):
        with self.assertRaises(LedgerError):
            self.register(consent="yes")
        with self.assertRaises(LedgerError):
            self.register(workstream="unapproved_lane")

    def test_unapproved_fields_cannot_be_written(self):
        subject = self.register()
        with self.assertRaises(LedgerError):
            self.ledger.update(subject, name="not-allowed")

    def test_audit_chain_verifies_after_mutations(self):
        subject = self.register()
        self.ledger.update(subject, eligibility="verified")
        result = self.ledger.verify_audit_chain()
        self.assertTrue(result["valid"])
        self.assertEqual(result["events"], 2)

    def test_audit_chain_detects_tampering(self):
        self.register()
        with sqlite3.connect(self.db) as connection:
            connection.execute("UPDATE audit_events SET payload_json='{}' WHERE sequence=1")
        self.assertFalse(self.ledger.verify_audit_chain()["valid"])

    def test_audit_payload_contains_only_non_identifying_fields(self):
        self.register()
        with sqlite3.connect(self.db) as connection:
            payload = connection.execute(
                "SELECT payload_json FROM audit_events"
            ).fetchone()[0]
        decoded = json.loads(payload)
        forbidden = {"name", "dob", "address", "phone", "email", "case_number", "medical_record"}
        self.assertFalse(forbidden.intersection(decoded))

    def test_unknown_beneficiary_cannot_be_updated(self):
        with self.assertRaises(LedgerError):
            self.ledger.update("f" * 32, eligibility="verified")

    def test_workstream_filter_rejects_unknown_lane(self):
        with self.assertRaises(LedgerError):
            self.ledger.aggregates("unapproved_lane")

if __name__ == "__main__":
    unittest.main()
