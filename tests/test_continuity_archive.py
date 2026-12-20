import tempfile
import unittest
from pathlib import Path

from unified_field.continuity_archive import ArchiveError, ContinuityArchive


class ContinuityArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "archive"
        self.key = b"K" * 32
        self.archive = ContinuityArchive(self.root, self.key)
        self.policy = ContinuityArchive.synthetic_consent_policy()
        self.request = ContinuityArchive.synthetic_consent_request()

    def tearDown(self):
        self.tmp.cleanup()

    def add(self, content=b"synthetic fixture"):
        return self.archive.add_record(content, consent_policy=self.policy,
            consent_request=self.request, synthetic_fixture=True, media_type="text/plain")

    def test_add_and_verify_synthetic_record(self):
        result = self.add()
        self.assertEqual(result["classification"], "synthetic")
        self.assertEqual(self.archive.verify(), {"ok": True, "checked": 1, "errors": []})

    def test_rejects_non_synthetic_record(self):
        with self.assertRaisesRegex(ArchiveError, "synthetic fixtures only"):
            self.archive.add_record(b"not allowed", consent_policy=self.policy,
                consent_request=self.request, synthetic_fixture=False)

    def test_rejects_missing_consent(self):
        with self.assertRaisesRegex(ArchiveError, "consent denied"):
            self.archive.add_record(b"fixture", consent_policy={"schema_version": "1.0", "grants": []},
                consent_request=self.request, synthetic_fixture=True)

    def test_rejects_scope_expansion(self):
        request = dict(self.request, purpose="other-purpose")
        with self.assertRaisesRegex(ArchiveError, "exact synthetic-fixture scope"):
            self.archive.add_record(b"fixture", consent_policy=self.policy,
                consent_request=request, synthetic_fixture=True)

    def test_tampered_ciphertext_fails_verification(self):
        item = self.add()
        object_path = self.root / "objects" / f"{item['record_id']}.bin"
        object_path.write_bytes(b"tampered")
        self.assertFalse(self.archive.verify()["ok"])

    def test_backup_and_isolated_restore(self):
        self.add()
        backup = self.archive.backup(Path(self.tmp.name) / "backup")
        restored, report = ContinuityArchive.restore(backup, Path(self.tmp.name) / "restored", self.key)
        self.assertTrue(report["ok"])
        self.assertEqual(report["checked"], 1)
        self.assertTrue(restored.verify()["ok"])

    def test_refuses_backup_overwrite(self):
        self.add()
        target = Path(self.tmp.name) / "existing"
        target.mkdir()
        with self.assertRaisesRegex(ArchiveError, "already exists"):
            self.archive.backup(target)

    def test_wrong_key_fails_restore_and_cleans_destination(self):
        self.add()
        backup = self.archive.backup(Path(self.tmp.name) / "backup")
        target = Path(self.tmp.name) / "bad-restore"
        with self.assertRaisesRegex(ArchiveError, "failed verification"):
            ContinuityArchive.restore(backup, target, b"X" * 32)
        self.assertFalse(target.exists())


if __name__ == "__main__":
    unittest.main()
