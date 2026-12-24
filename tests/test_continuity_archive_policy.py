import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from continuity_archive import ArchiveError, add_record, restore_record, verify_archive

KEY = b"\x17" * 32


def policy(status="active"):
    return {"schema_version": "1.0", "grants": [{
        "id": "synthetic-grant-1", "subject": "synthetic-subject",
        "action": "archive", "data_classes": ["synthetic-note"],
        "destination": "local-continuity-archive", "purpose": "continuity-test",
        "status": status,
    }]}


def request():
    return {"subject": "synthetic-subject", "action": "archive",
            "data_classes": ["synthetic-note"],
            "destination": "local-continuity-archive", "purpose": "continuity-test"}


class ContinuityArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "archive"
        self.source = Path(self.temp.name) / "source.txt"
        self.source.write_bytes(b"synthetic continuity record\x00\x01")
        self.output = Path(self.temp.name) / "restored.txt"

    def tearDown(self):
        self.temp.cleanup()

    def test_encrypted_round_trip_and_verify(self):
        result = add_record(self.root, self.source, policy(), request(),
                            "synthetic-note", "text/plain", KEY)
        self.assertEqual(verify_archive(self.root, KEY)["records_verified"], 1)
        restored = restore_record(self.root, result["record_id"], self.output, KEY)
        self.assertEqual(self.output.read_bytes(), self.source.read_bytes())
        self.assertEqual(restored["record_id"], result["record_id"])

    def test_missing_consent_fails_closed(self):
        with self.assertRaisesRegex(ArchiveError, "consent denied"):
            add_record(self.root, self.source, policy("revoked"), request(),
                       "synthetic-note", "text/plain", KEY)

    def test_wrong_action_is_rejected_even_if_policy_allows_it(self):
        req = request()
        req["action"] = "export"
        pol = policy()
        pol["grants"][0]["action"] = "export"
        with self.assertRaisesRegex(ArchiveError, "action=archive"):
            add_record(self.root, self.source, pol, req, "synthetic-note", "text/plain", KEY)

    def test_wrong_destination_is_rejected(self):
        req = request()
        req["destination"] = "https://remote.example"
        pol = policy()
        pol["grants"][0]["destination"] = "https://remote.example"
        with self.assertRaisesRegex(ArchiveError, "destination=local-continuity-archive"):
            add_record(self.root, self.source, pol, req, "synthetic-note", "text/plain", KEY)

    def test_data_class_must_be_in_request(self):
        with self.assertRaisesRegex(ArchiveError, "included"):
            add_record(self.root, self.source, policy(), request(),
                       "other-class", "text/plain", KEY)

    def test_ciphertext_tampering_is_detected(self):
        result = add_record(self.root, self.source, policy(), request(),
                            "synthetic-note", "text/plain", KEY)
        obj = self.root / "objects" / (result["record_id"] + ".hfa")
        data = bytearray(obj.read_bytes())
        data[-1] ^= 1
        obj.write_bytes(data)
        with self.assertRaisesRegex(ArchiveError, "ciphertext digest mismatch"):
            verify_archive(self.root, KEY)

    def test_wrong_key_fails_authentication(self):
        add_record(self.root, self.source, policy(), request(),
                   "synthetic-note", "text/plain", KEY)
        with self.assertRaisesRegex(ArchiveError, "ciphertext digest mismatch|authenticated decryption failed"):
            verify_archive(self.root, b"\x18" * 32)

    def test_restore_refuses_overwrite(self):
        result = add_record(self.root, self.source, policy(), request(),
                            "synthetic-note", "text/plain", KEY)
        self.output.write_text("existing", encoding="utf-8")
        with self.assertRaisesRegex(ArchiveError, "already exists"):
            restore_record(self.root, result["record_id"], self.output, KEY)
        self.assertEqual(self.output.read_text(encoding="utf-8"), "existing")

    def test_invalid_record_id_rejected(self):
        with self.assertRaisesRegex(ArchiveError, "invalid record id"):
            restore_record(self.root, "../manifest", self.output, KEY)

    def test_archive_contains_no_plaintext(self):
        add_record(self.root, self.source, policy(), request(),
                   "synthetic-note", "text/plain", KEY)
        blob = next((self.root / "objects").glob("*.hfa")).read_bytes()
        self.assertNotIn(b"synthetic continuity record", blob)


if __name__ == "__main__":
    unittest.main()
