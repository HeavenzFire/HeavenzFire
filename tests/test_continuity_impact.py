import base64
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from continuity_archive import (
    backup_archive, decode_key, delete_record, generate_key, read_record, store_record, verify_archive,
)
from impact_ledger import initialize, monthly_report, record_event, total_report
import tools.continuity_archive as package_archive

KEY = b"\x11" * 32
POLICY = {
    "schema_version": "1.0",
    "grants": [{
        "id": "synthetic-grant-01",
        "subject": "synthetic-owner",
        "action": "archive",
        "data_classes": ["synthetic-fixture"],
        "destination": "local-archive",
        "purpose": "continuity-test",
        "status": "active",
    }],
}
REQUEST = {
    "subject": "synthetic-owner",
    "action": "archive",
    "data_classes": ["synthetic-fixture"],
    "destination": "local-archive",
    "purpose": "continuity-test",
}


class ContinuityArchiveTests(unittest.TestCase):
    def test_package_import_path(self):
        self.assertEqual(len(package_archive.decode_key(package_archive.generate_key())), 32)

    def test_key_generation_and_validation(self):
        encoded = generate_key()
        self.assertEqual(len(decode_key(encoded)), 32)
        with self.assertRaises(ValueError):
            decode_key(base64.b64encode(b"short").decode())

    def test_consent_gated_encrypted_round_trip(self):
        with tempfile.TemporaryDirectory() as temp:
            payload = b"SYNTHETIC-ARCHIVE-FIXTURE"
            result = store_record(temp, POLICY, REQUEST, payload, KEY)
            stored = (Path(temp) / "records" / f"{result['record_id']}.json").read_bytes()
            self.assertNotIn(payload, stored)
            self.assertEqual(read_record(temp, result["record_id"], KEY), payload)
            self.assertEqual(verify_archive(temp, KEY), {
                "records_checked": 1, "records_valid": 1, "records_failed": 0
            })

    def test_missing_consent_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(PermissionError):
                store_record(temp, {"schema_version": "1.0", "grants": []},
                             REQUEST, b"synthetic", KEY)

    def test_wrong_key_fails_authentication(self):
        with tempfile.TemporaryDirectory() as temp:
            result = store_record(temp, POLICY, REQUEST, b"synthetic", KEY)
            with self.assertRaises(Exception):
                read_record(temp, result["record_id"], b"\x22" * 32)

    def test_tampered_ciphertext_is_detected(self):
        with tempfile.TemporaryDirectory() as temp:
            result = store_record(temp, POLICY, REQUEST, b"synthetic", KEY)
            path = Path(temp) / "records" / f"{result['record_id']}.json"
            envelope = json.loads(path.read_text())
            raw = bytearray(base64.b64decode(envelope["ciphertext_b64"]))
            raw[0] ^= 1
            envelope["ciphertext_b64"] = base64.b64encode(raw).decode()
            path.write_text(json.dumps(envelope))
            with self.assertRaises(ValueError):
                read_record(temp, result["record_id"], KEY)

    def test_symlinked_records_directory_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            outside = Path(temp) / "outside"
            outside.mkdir()
            root = Path(temp) / "archive"
            root.mkdir()
            try:
                (root / "records").symlink_to(outside, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("directory symlinks unavailable on this runner")
            with self.assertRaises(ValueError):
                store_record(root, POLICY, REQUEST, b"synthetic", KEY)

    def test_symlinked_record_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            outside = Path(temp) / "outside.json"
            outside.write_text("{}")
            root = Path(temp) / "archive"
            records = root / "records"
            records.mkdir(parents=True)
            record_id = "123e4567-e89b-12d3-a456-426614174000"
            try:
                (records / f"{record_id}.json").symlink_to(outside)
            except (OSError, NotImplementedError):
                self.skipTest("file symlinks unavailable on this runner")
            with self.assertRaises(ValueError):
                read_record(root, record_id, KEY)

    def test_path_traversal_record_id_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(ValueError):
                read_record(temp, "../secrets", KEY)

    def test_delete_requires_explicit_confirmation(self):
        with tempfile.TemporaryDirectory() as temp:
            result = store_record(temp, POLICY, REQUEST, b"synthetic", KEY)
            with self.assertRaises(PermissionError):
                delete_record(temp, result["record_id"])
            self.assertTrue(delete_record(temp, result["record_id"], confirm=True))
            self.assertFalse(delete_record(temp, result["record_id"], confirm=True))

    def test_backup_is_verified_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as temp:
            source = Path(temp) / "source"
            backup = Path(temp) / "backup"
            store_record(source, POLICY, REQUEST, b"synthetic", KEY)
            result = backup_archive(source, backup, KEY)
            self.assertEqual(result["records_valid"], 1)
            with self.assertRaises(FileExistsError):
                backup_archive(source, backup, KEY)


class ImpactLedgerTests(unittest.TestCase):
    def test_counts_unique_people_without_storing_raw_reference(self):
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "impact.sqlite"
            secret = b"impact-test-secret-material-32-bytes!!"
            initialize(db)
            when = datetime(2026, 12, 5, 12, tzinfo=timezone.utc)
            self.assertTrue(record_event(db, "synthetic-person-1", "reached", secret, when))
            self.assertFalse(record_event(db, "synthetic-person-1", "reached", secret, when))
            self.assertTrue(record_event(db, "synthetic-person-1", "helped", secret, when))
            self.assertTrue(record_event(db, "synthetic-person-2", "reached", secret, when))
            report = monthly_report(db, "2026-12")
            self.assertEqual(report["reached"], 2)
            self.assertEqual(report["helped"], 1)
            self.assertEqual(total_report(db)["reached"], 2)
            raw = db.read_bytes()
            self.assertNotIn(b"synthetic-person-1", raw)

    def test_different_secret_prevents_cross_database_linkage(self):
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "impact.sqlite"
            initialize(db)
            when = datetime(2026, 12, 5, tzinfo=timezone.utc)
            record_event(db, "same-pseudonym", "reached", b"a" * 32, when)
            record_event(db, "same-pseudonym", "reached", b"b" * 32, when)
            self.assertEqual(monthly_report(db, "2026-12")["reached"], 2)

    def test_naive_timestamp_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "impact.sqlite"
            initialize(db)
            with self.assertRaises(ValueError):
                record_event(db, "synthetic-person", "reached", b"a" * 32,
                             datetime(2026, 12, 5))


if __name__ == "__main__":
    unittest.main()
