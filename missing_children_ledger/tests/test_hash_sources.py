import hashlib
import tempfile
import unittest
from pathlib import Path

from missing_children_ledger.hash_sources import build_manifest


class SourceContentHashTests(unittest.TestCase):
    def test_hashes_original_bytes_and_keeps_missing_source_explicit(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "SOURCE_A.source").write_bytes(b"original source bytes\x00")
            sources = [
                {"source_id": "SOURCE_A", "url": "https://example.invalid/a"},
                {"source_id": "SOURCE_B", "url": "https://example.invalid/b"},
            ]
            manifest = build_manifest(sources, root)
            self.assertEqual(manifest["counts"], {
                "expected": 2, "hashed": 1, "missing_or_unhashed": 1
            })
            hashed = manifest["sources"][0]
            missing = manifest["sources"][1]
            self.assertEqual(hashed["content_sha256"], hashlib.sha256(b"original source bytes\x00").hexdigest())
            self.assertEqual(hashed["status"], "hashed_original_bytes")
            self.assertIsNone(missing["content_sha256"])
            self.assertEqual(missing["status"], "missing_original_bytes")
            self.assertIn("not a content hash", missing["reason"])

    def test_empty_snapshot_directory_does_not_hash_metadata(self):
        with tempfile.TemporaryDirectory() as temp:
            manifest = build_manifest(
                [{"source_id": "SOURCE_A", "url": "https://example.invalid/a",
                  "metadata_sha256": "a" * 64}],
                Path(temp),
            )
            self.assertEqual(manifest["counts"]["hashed"], 0)
            self.assertIsNone(manifest["sources"][0]["content_sha256"])

    def test_current_inventory_closure_is_34_expected_0_hashed(self):
        import json
        inventory = Path(__file__).resolve().parents[1] / "data" / "sources.json"
        sources = json.loads(inventory.read_text(encoding="utf-8"))
        snapshot_dir = inventory.parent.parent / "snapshots"
        manifest = build_manifest(sources, snapshot_dir)
        self.assertEqual(manifest["counts"], {
            "expected": 34, "hashed": 0, "missing_or_unhashed": 34
        })

    def test_snapshot_symlink_escape_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp, tempfile.TemporaryDirectory() as outside:
            root = Path(temp)
            outside_file = Path(outside) / "bytes"
            outside_file.write_bytes(b"not in snapshot directory")
            (root / "SOURCE_A.source").symlink_to(outside_file)
            with self.assertRaises(ValueError):
                build_manifest(
                    [{"source_id": "SOURCE_A", "url": "https://example.invalid/a"}],
                    root,
                )


if __name__ == "__main__":
    unittest.main()
