import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from impact_ledger import ImpactLedgerError, record_event, subject_reference, summarize

KEY = b"impact-ledger-test-key-material-32-bytes-minimum"


class ImpactLedgerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "impact.jsonl"

    def tearDown(self):
        self.temp.cleanup()

    def test_unique_people_counted_once_per_event_and_period(self):
        a = record_event(self.path, "2026-12", "reached", "random-subject-token-0001", KEY)
        b = record_event(self.path, "2026-12", "reached", "random-subject-token-0001", KEY)
        c = record_event(self.path, "2026-12", "helped", "random-subject-token-0001", KEY)
        self.assertTrue(a["recorded"])
        self.assertFalse(b["recorded"])
        self.assertTrue(c["recorded"])
        counts = summarize(self.path)["periods"]["2026-12"]
        self.assertEqual(counts["reached"], 1)
        self.assertEqual(counts["helped"], 1)

    def test_raw_subject_token_is_not_persisted(self):
        token = "random-subject-token-0002"
        record_event(self.path, "2026-12", "engaged", token, KEY)
        self.assertNotIn(token, self.path.read_text(encoding="utf-8"))
        self.assertEqual(len(subject_reference(token, KEY)), 64)

    def test_names_and_emails_rejected_as_subject_tokens(self):
        for token in ("Jane Doe", "jane@example.com", "+15555550100"):
            with self.subTest(token=token):
                with self.assertRaises(ImpactLedgerError):
                    record_event(self.path, "2026-12", "reached", token, KEY)

    def test_period_filter(self):
        record_event(self.path, "2026-11", "reached", "random-subject-token-0003", KEY)
        record_event(self.path, "2026-12", "reached", "random-subject-token-0004", KEY)
        self.assertEqual(list(summarize(self.path, "2026-11")["periods"]), ["2026-11"])

    def test_invalid_period_and_event_rejected(self):
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-13", "reached", "random-subject-token-0005", KEY)
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-12", "impressions", "random-subject-token-0005", KEY)

    def test_malformed_ledger_fails_closed(self):
        self.path.write_text("{not-json}\n", encoding="utf-8")
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-12", "reached", "random-subject-token-0006", KEY)

    def test_different_secret_produces_different_reference(self):
        token = "random-subject-token-0007"
        self.assertNotEqual(subject_reference(token, KEY),
                            subject_reference(token, b"different-secret-key-material-32-bytes"))


if __name__ == "__main__":
    unittest.main()
