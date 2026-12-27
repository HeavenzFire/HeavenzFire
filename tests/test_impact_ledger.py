import sqlite3
import tempfile
import unittest
from pathlib import Path

from unified_field.impact_ledger import ImpactLedger, ImpactLedgerError


class ImpactLedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "impact.sqlite3"
        self.ledger = ImpactLedger(self.path, b"P" * 32)

    def tearDown(self):
        self.ledger.close()
        self.tmp.cleanup()

    def record(self, subject="synthetic-person-1", kind="reached", **kwargs):
        return self.ledger.record(subject_ref=subject, event_type=kind,
            consent_confirmed=True, synthetic_fixture=True,
            occurred_at="2026-12-05T12:00:00+00:00", **kwargs)

    def test_unique_people_deduplicated_by_event_type(self):
        self.record("person-a", "reached")
        self.record("person-a", "reached")
        self.record("person-b", "reached")
        report = self.ledger.report("2026-12")
        self.assertEqual(report["unique_people_reached"], 2)
        self.assertEqual(report["events_recorded"], 3)

    def test_helped_requires_documented_outcome(self):
        with self.assertRaisesRegex(ImpactLedgerError, "outcome_code and evidence_ref"):
            self.record("person-a", "helped")

    def test_helped_outcome_counted(self):
        self.record("person-a", "helped", outcome_code="resource-accessed", evidence_ref="fixture:outcome-1")
        report = self.ledger.report("2026-12")
        self.assertEqual(report["unique_people_helped"], 1)
        self.assertEqual(report["documented_outcomes"], 1)

    def test_consent_is_required(self):
        with self.assertRaisesRegex(ImpactLedgerError, "consent confirmation"):
            self.ledger.record(subject_ref="person", event_type="reached",
                consent_confirmed=False, synthetic_fixture=True)

    def test_live_collection_is_disabled(self):
        with self.assertRaisesRegex(ImpactLedgerError, "synthetic fixtures only"):
            self.ledger.record(subject_ref="person", event_type="reached",
                consent_confirmed=True, synthetic_fixture=False)

    def test_raw_references_are_not_stored(self):
        self.record("synthetic-person-secret", "reached", community_ref="synthetic-community-secret")
        db = sqlite3.connect(self.path)
        try:
            dump = repr(db.execute("SELECT * FROM events").fetchall())
        finally:
            db.close()
        self.assertNotIn("synthetic-person-secret", dump)
        self.assertNotIn("synthetic-community-secret", dump)

    def test_duplicate_event_id_rejected(self):
        import uuid
        event_id = str(uuid.uuid4())
        self.record("person-a", "reached", event_id=event_id)
        with self.assertRaises(sqlite3.IntegrityError):
            self.record("person-b", "reached", event_id=event_id)

    def test_invalid_month_rejected(self):
        with self.assertRaises(ImpactLedgerError):
            self.ledger.report("2026-13")
        with self.assertRaises(ImpactLedgerError):
            self.ledger.report(202612)

    def test_malformed_event_fields_fail_closed(self):
        with self.assertRaises(ImpactLedgerError):
            self.ledger.record(subject_ref="person", event_type=["reached"],
                consent_confirmed=True, synthetic_fixture=True)
        with self.assertRaises(ImpactLedgerError):
            self.record("person", "helped", outcome_code=123, evidence_ref="fixture:1")
        with self.assertRaises(ImpactLedgerError):
            self.ledger.record(subject_ref="person", event_type="reached",
                consent_confirmed=True, synthetic_fixture=True, occurred_at=123)


if __name__ == "__main__":
    unittest.main()
