import json
import shutil
import tempfile
import unittest
from pathlib import Path

from tools.recovery_bundle import (
    MANIFEST, build_manifest, canonical, create_bundle, inventory,
    restore_bundle, verify_bundle,
)

class RecoveryBundleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.source = self.root / "source"
        (self.source / "nested").mkdir(parents=True)
        (self.source / "alpha.txt").write_text("alpha\n", encoding="utf-8")
        (self.source / "nested" / "beta.bin").write_bytes(b"\\x00\\x01\\xff")
        self.bundle = self.root / "independent-copy"
        self.destination = self.root / "clean-room" / "restored"

    def tearDown(self):
        self.temp.cleanup()

    def test_manifest_is_deterministic(self):
        rows = [
            {"path": "b", "size": 1, "sha256": "0" * 64},
            {"path": "a", "size": 2, "sha256": "1" * 64},
        ]
        self.assertEqual(build_manifest(rows), build_manifest(list(reversed(rows))))
        self.assertEqual(canonical({"b": 1, "a": 2}), canonical({"a": 2, "b": 1}))

    def test_clean_room_restore_uses_independent_copy(self):
        self.assertEqual(create_bundle(self.source, self.bundle)["status"], "verified")
        self.assertEqual(verify_bundle(self.bundle)["files"], 2)
        shutil.rmtree(self.source)
        result = restore_bundle(self.bundle, self.destination)
        self.assertEqual(result["restore_status"], "completed")
        self.assertEqual((self.destination / "alpha.txt").read_text(encoding="utf-8"), "alpha\n")
        self.assertEqual((self.destination / "nested" / "beta.bin").read_bytes(), b"\\x00\\x01\\xff")

    def test_content_tamper_is_detected(self):
        create_bundle(self.source, self.bundle)
        (self.bundle / "alpha.txt").write_text("tampered", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "content mismatch"):
            verify_bundle(self.bundle)

    def test_unexpected_file_is_detected(self):
        create_bundle(self.source, self.bundle)
        (self.bundle / "extra.txt").write_text("extra", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            verify_bundle(self.bundle)

    def test_existing_destination_is_never_overwritten(self):
        create_bundle(self.source, self.bundle)
        self.destination.parent.mkdir()
        self.destination.write_text("keep")
        with self.assertRaises(FileExistsError):
            restore_bundle(self.bundle, self.destination)
        self.assertEqual(self.destination.read_text(), "keep")

    def test_manifest_tamper_is_detected(self):
        create_bundle(self.source, self.bundle)
        path = self.bundle / MANIFEST
        data = json.loads(path.read_text(encoding="utf-8"))
        data["totals"]["files"] += 1
        path.write_text(json.dumps(data), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "digest|totals"):
            verify_bundle(self.bundle)

    def test_casefold_duplicate_paths_are_rejected(self):
        rows = [
            {"path": "A", "size": 0, "sha256": "0" * 64},
            {"path": "a", "size": 0, "sha256": "0" * 64},
        ]
        bad = self.root / "bad"
        bad.mkdir()
        (bad / MANIFEST).write_text(json.dumps(build_manifest(rows)), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "duplicate|case-colliding"):
            verify_bundle(bad)

    def test_secret_patterns_are_excluded(self):
        (self.source / ".env.production").write_text("private", encoding="utf-8")
        (self.source / "service.pem").write_text("private", encoding="utf-8")
        create_bundle(self.source, self.bundle)
        manifest = json.loads((self.bundle / MANIFEST).read_text(encoding="utf-8"))
        paths = {entry["path"] for entry in manifest["entries"]}
        self.assertNotIn(".env.production", paths)
        self.assertNotIn("service.pem", paths)
        self.assertTrue(manifest["exclusion_policy"])

    def test_symlink_source_is_rejected(self):
        target = self.root / "target"
        target.write_text("x", encoding="utf-8")
        try:
            (self.source / "link").symlink_to(target)
        except (OSError, NotImplementedError):
            self.skipTest("symlink creation unavailable")
        with self.assertRaisesRegex(ValueError, "symlink"):
            inventory(self.source)

    def test_path_traversal_is_rejected(self):
        from tools.recovery_bundle import safe_relative
        for value in ("../escape", "/absolute", "C:/drive", "nested/../../escape"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                safe_relative(value)

if __name__ == "__main__":
    unittest.main(verbosity=2)
