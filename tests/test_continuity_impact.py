import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from continuity_archive import ArchiveError, add_record, load_key, restore_record, verify_archive
from impact_ledger import ImpactLedgerError, record_event as record_impact_event, summarize
import tools.continuity_archive as package_archive

KEY = bytes([0x11]) * 32
POLICY = {
    "schema_version": "1.0",
    "grants": [{
        "id": "synthetic-grant-01",
        "subject": "synthetic-owner",
        "action": "archive",
        "data_classes": ["synthetic-fixture"],
        "destination": "local-continuity-archive",
        "purpose": "continuity-test",
        "status": "active",
    }],
}
REQUEST = {
    "subject": "synthetic-owner",
    "action": "archive",
    "data_classes": ["synthetic-fixture"],
    "destination": "local-continuity-archive",
    "purpose": "continuity-test",
}


class ContinuityArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "archive"
        self.source = Path(self.temp.name) / "synthetic.bin"
        self.source.write_bytes(b"SYNTHETIC-ARCHIVE-FIXTURE")

    def tearDown(self):
        self.temp.cleanup()

    def add_fixture(self, *, policy=POLICY, request=REQUEST):
        return add_record(
            self.root, self.source, policy, request,
            "synthetic-fixture", "application/octet-stream", KEY,
        )

    def test_package_import_path_exposes_current_api(self):
        self.assertTrue(callable(package_archive.add_record))
        self.assertTrue(callable(package_archive.restore_record))
        self.assertTrue(callable(package_archive.verify_archive))
        self.assertTrue(callable(package_archive.load_key))

    def test_key_loading_requires_explicit_32_byte_key(self):
        with patch.dict(os.environ, {"HF_ARCHIVE_KEY_B64": ""}):
            with self.assertRaises(ArchiveError):
                load_key()
        with patch.dict(os.environ, {"HF_ARCHIVE_KEY_B64": "c2hvcnQ="}):
            with self.assertRaises(ArchiveError):
                load_key()

    def test_consent_gated_encrypted_round_trip_and_verification(self):
        result = self.add_fixture()
        stored = (self.root / "objects" / f"{result['record_id']}.hfa").read_bytes()
        self.assertNotIn(self.source.read_bytes(), stored)
        restored = Path(self.temp.name) / "restored.bin"
        restore_record(self.root, result["record_id"], restored, KEY)
        self.assertEqual(restored.read_bytes(), self.source.read_bytes())
        self.assertEqual(verify_archive(self.root, KEY), {"records_verified": 1})

    def test_missing_consent_fails_closed(self):
        with self.assertRaisesRegex(ArchiveError, "consent denied"):
            self.add_fixture(policy={"schema_version": "1.0", "grants": []})
        self.assertFalse((self.root / "manifest.json").exists())

    def test_ungranted_data_class_fails_closed(self):
        request = {**REQUEST, "data_classes": ["synthetic-fixture", "unapproved-class"]}
        with self.assertRaisesRegex(ArchiveError, "consent denied"):
            self.add_fixture(request=request)
        self.assertFalse((self.root / "manifest.json").exists())

    def test_wrong_key_fails_authenticated_decryption(self):
        result = self.add_fixture()
        with self.assertRaisesRegex(ArchiveError, "authenticated decryption failed"):
            restore_record(self.root, result["record_id"], Path(self.temp.name) / "wrong.bin", bytes([0x22]) * 32)

    def test_tampered_ciphertext_is_detected(self):
        result = self.add_fixture()
        object_path = self.root / "objects" / f"{result['record_id']}.hfa"
        damaged = bytearray(object_path.read_bytes())
        damaged[-1] ^= 1
        object_path.write_bytes(damaged)
        with self.assertRaisesRegex(ArchiveError, "ciphertext digest mismatch"):
            verify_archive(self.root, KEY)

    def test_restore_refuses_to_overwrite_existing_destination(self):
        result = self.add_fixture()
        destination = Path(self.temp.name) / "existing.bin"
        destination.write_bytes(b"do-not-overwrite")
        with self.assertRaisesRegex(ArchiveError, "refusing to overwrite"):
            restore_record(self.root, result["record_id"], destination, KEY)
        self.assertEqual(destination.read_bytes(), b"do-not-overwrite")


class ImpactLedgerTests(unittest.TestCase):
    def policy_and_request(self, token, status="active"):
        request = {
            "subject": token,
            "action": "impact-measurement",
            "data_classes": ["pseudonymous-impact-event"],
            "destination": "local-impact-ledger",
            "purpose": "synthetic-impact-test",
        }
        policy = {
            "schema_version": "1.0",
            "grants": [{
                "id": "grant-" + token,
                "subject": token,
                "action": "impact-measurement",
                "data_classes": ["pseudonymous-impact-event"],
                "destination": "local-impact-ledger",
                "purpose": "synthetic-impact-test",
                "status": status,
            }],
        }
        return policy, request

    def test_counts_unique_subjects_and_never_stores_raw_tokens(self):
        with tempfile.TemporaryDirectory() as temp:
            ledger = Path(temp) / "impact.jsonl"
            first = "synthetic-subject-0001"
            second = "synthetic-subject-0002"
            policy, request = self.policy_and_request(first)
            self.assertTrue(record_impact_event(ledger, "2026-12", "reached", first,
                                                bytes([0x33]) * 32, policy, request)["recorded"])
            duplicate = record_impact_event(ledger, "2026-12", "reached", first,
                                            bytes([0x33]) * 32, policy, request)
            self.assertFalse(duplicate["recorded"])
            self.assertTrue(record_impact_event(ledger, "2026-12", "helped", first,
                                                bytes([0x33]) * 32, policy, request)["recorded"])
            policy2, request2 = self.policy_and_request(second)
            self.assertTrue(record_impact_event(ledger, "2026-12", "reached", second,
                                                bytes([0x33]) * 32, policy2, request2)["recorded"])
            summary = summarize(ledger, "2026-12")
            self.assertEqual(summary["periods"]["2026-12"]["reached"], 2)
            self.assertEqual(summary["periods"]["2026-12"]["helped"], 1)
            raw = ledger.read_bytes()
            self.assertNotIn(first.encode(), raw)
            self.assertNotIn(second.encode(), raw)

    def test_different_hmac_keys_prevent_cross_database_linkage(self):
        with tempfile.TemporaryDirectory() as temp:
            ledger = Path(temp) / "impact.jsonl"
            token = "synthetic-subject-0003"
            policy, request = self.policy_and_request(token)
            record_impact_event(ledger, "2026-12", "reached", token,
                                bytes([0x41]) * 32, policy, request)
            record_impact_event(ledger, "2026-12", "reached", token,
                                bytes([0x42]) * 32, policy, request)
            self.assertEqual(summarize(ledger, "2026-12")["periods"]["2026-12"]["reached"], 2)

    def test_individual_consent_is_required_and_revocation_denies(self):
        with tempfile.TemporaryDirectory() as temp:
            ledger = Path(temp) / "impact.jsonl"
            token = "synthetic-subject-0004"
            policy, request = self.policy_and_request(token, status="revoked")
            with self.assertRaisesRegex(ImpactLedgerError, "consent denied"):
                record_impact_event(ledger, "2026-12", "reached", token,
                                    bytes([0x33]) * 32, policy, request)
            self.assertFalse(ledger.exists())

    def test_invalid_subject_token_and_period_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            ledger = Path(temp) / "impact.jsonl"
            token = "synthetic-subject-0005"
            policy, request = self.policy_and_request(token)
            with self.assertRaisesRegex(ImpactLedgerError, "random opaque"):
                record_impact_event(ledger, "2026-12", "reached", "not-a-valid-token",
                                    bytes([0x33]) * 32, policy, request)
            with self.assertRaisesRegex(ImpactLedgerError, "YYYY-MM"):
                record_impact_event(ledger, "2026-13", "reached", token,
                                    bytes([0x33]) * 32, policy, request)

    def test_malformed_ledger_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            ledger = Path(temp) / "impact.jsonl"
            ledger.write_text("{malformed\\n", encoding="utf-8")
            token = "synthetic-subject-0006"
            policy, request = self.policy_and_request(token)
            with self.assertRaisesRegex(ImpactLedgerError, "unreadable or malformed"):
                record_impact_event(ledger, "2026-12", "reached", token,
                                    bytes([0x33]) * 32, policy, request)


if __name__ == "__main__":
    unittest.main()
