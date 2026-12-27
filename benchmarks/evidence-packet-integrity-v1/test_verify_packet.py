import hashlib
import tempfile
import unittest
from pathlib import Path
from verify_packet import verify


class PacketIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "stdout.txt").write_text("PASS 2/2\n", encoding="utf-8")
        digest = hashlib.sha256((self.root / "stdout.txt").read_bytes()).hexdigest()
        self.manifest = {
            "repository": "example/repo", "branch": "feature/test",
            "commit": "a" * 40, "run_id": "run-1",
            "test_command": "python -m unittest",
            "exit_code": 0,
            "test_counts": {"defined": 2, "executed": 2, "passed": 2, "failed": 0, "skipped": 0, "not_run": 0},
            "artifacts": [{"path": "stdout.txt", "sha256": digest}]
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_valid_packet_passes(self):
        self.assertTrue(verify(self.manifest, self.root)["pass"])

    def test_hash_mismatch_fails(self):
        self.manifest["artifacts"][0]["sha256"] = "0" * 64
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_inconsistent_counts_fail(self):
        self.manifest["test_counts"]["passed"] = 1
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_missing_artifact_fails(self):
        self.manifest["artifacts"][0]["path"] = "missing.txt"
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_nonzero_command_exit_fails(self):
        self.manifest["exit_code"] = 1
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_boolean_count_is_rejected(self):
        self.manifest["test_counts"]["passed"] = True
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_failed_count_cannot_pass(self):
        self.manifest["test_counts"].update({"failed": 1, "passed": 1})
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_path_traversal_is_rejected(self):
        self.manifest["artifacts"][0]["path"] = "../outside.txt"
        self.assertFalse(verify(self.manifest, self.root)["pass"])

    def test_malformed_artifact_is_rejected(self):
        self.manifest["artifacts"] = ["stdout.txt"]
        self.assertFalse(verify(self.manifest, self.root)["pass"])


if __name__ == "__main__":
    unittest.main()
