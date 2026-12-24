import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from impact_ledger import ImpactLedgerError, record_event, subject_reference, summarize

KEY = b"impact-ledger-test-key-material-32-bytes-minimum"


def consent(token, status="active"):
    policy = {"schema_version": "1.0", "grants": [{
        "id": "synthetic-impact-grant-" + token[-4:],
        "subject": token,
        "action": "impact-measurement",
        "data_classes": ["pseudonymous-impact-event"],
        "destination": "local-impact-ledger",
        "purpose": "aggregate-impact-reporting",
        "status": status,
    }]}
    request = {
        "subject": token,
        "action": "impact-measurement",
        "data_classes": ["pseudonymous-impact-event"],
        "destination": "local-impact-ledger",
        "purpose": "aggregate-impact-reporting",
    }
    return policy, request


class ImpactLedgerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "impact.jsonl"

    def tearDown(self):
        self.temp.cleanup()

    def record(self, token, event="reached", period="2026-12", status="active"):
        policy, request = consent(token, status)
        return record_event(self.path, period, event, token, KEY, policy, request)

    def test_unique_people_counted_once_per_event_and_period(self):
        token = "random-subject-token-0001"
        a = self.record(token)
        b = self.record(token)
        c = self.record(token, event="helped")
        self.assertTrue(a["recorded"])
        self.assertFalse(b["recorded"])
        self.assertTrue(c["recorded"])
        counts = summarize(self.path)["periods"]["2026-12"]
        self.assertEqual(counts["reached"], 1)
        self.assertEqual(counts["helped"], 1)

    def test_raw_subject_token_is_not_persisted(self):
        token = "random-subject-token-0002"
        self.record(token, event="engaged")
        self.assertNotIn(token, self.path.read_text(encoding="utf-8"))
        self.assertEqual(len(subject_reference(token, KEY)), 64)

    def test_names_and_emails_rejected_as_subject_tokens(self):
        for token in ("Jane Doe", "jane@example.com", "+15555550100"):
            with self.subTest(token=token):
                policy, request = consent(token)
                with self.assertRaises(ImpactLedgerError):
                    record_event(self.path, "2026-12", "reached", token, KEY, policy, request)

    def test_period_filter(self):
        self.record("random-subject-token-0003", period="2026-11")
        self.record("random-subject-token-0004", period="2026-12")
        self.assertEqual(list(summarize(self.path, "2026-11")["periods"]), ["2026-11"])

    def test_invalid_period_and_event_rejected(self):
        token = "random-subject-token-0005"
        policy, request = consent(token)
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-13", "reached", token, KEY, policy, request)
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-12", "impressions", token, KEY, policy, request)

    def test_missing_or_revoked_consent_denies(self):
        token = "random-subject-token-0006"
        policy, request = consent(token, "revoked")
        with self.assertRaisesRegex(ImpactLedgerError, "consent denied"):
            record_event(self.path, "2026-12", "reached", token, KEY, policy, request)
        with self.assertRaisesRegex(ImpactLedgerError, "consent denied"):
            record_event(self.path, "2026-12", "reached", token, KEY,
                         {"schema_version": "1.0", "grants": []}, request)

    def test_subject_mismatch_denies(self):
        token = "random-subject-token-0007"
        policy, request = consent("random-subject-token-9999")
        with self.assertRaisesRegex(ImpactLedgerError, "individual"):
            record_event(self.path, "2026-12", "reached", token, KEY, policy, request)

    def test_malformed_ledger_fails_closed(self):
        self.path.write_text("{not-json}\n", encoding="utf-8")
        token = "random-subject-token-0008"
        policy, request = consent(token)
        with self.assertRaises(ImpactLedgerError):
            record_event(self.path, "2026-12", "reached", token, KEY, policy, request)

    def test_different_secret_produces_different_reference(self):
        token = "random-subject-token-0009"
        self.assertNotEqual(subject_reference(token, KEY),
                            subject_reference(token, b"different-secret-key-material-32-bytes"))


if __name__ == "__main__":
    unittest.main()
