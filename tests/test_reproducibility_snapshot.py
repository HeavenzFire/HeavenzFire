import json
import tempfile
import unittest
from pathlib import Path
from tools.reproducibility_snapshot import SnapshotError, create_manifest, write_manifest, verify_manifest, canonical_bytes, SCHEMA

class ReproducibilitySnapshotTests(unittest.TestCase):
    def test_manifest_is_deterministic_across_creation_order_and_roots(self):
        with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
            left, right = Path(a), Path(b)
            (left / "z.txt").write_text("z", encoding="utf-8"); (left / "a").mkdir(); (left / "a" / "x.txt").write_text("x", encoding="utf-8")
            (right / "a").mkdir(); (right / "a" / "x.txt").write_text("x", encoding="utf-8"); (right / "z.txt").write_text("z", encoding="utf-8")
            self.assertEqual(canonical_bytes(create_manifest(left)), canonical_bytes(create_manifest(right)))

    def test_create_verify_and_exclude_manifest_from_inventory(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "one.txt").write_text("one", encoding="utf-8")
            out = root / "evidence" / "manifest.json"
            result = write_manifest(root, out)
            self.assertEqual(len(result["files"]), 1)
            self.assertEqual(verify_manifest(root, out)["files"], 1)

    def test_detects_modified_content(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); file = root / "one"; file.write_text("before", encoding="utf-8"); out = root.parent / (root.name + ".json")
            try:
                write_manifest(root, out); file.write_text("after", encoding="utf-8")
                with self.assertRaisesRegex(SnapshotError, "content_mismatch"): verify_manifest(root, out)
            finally: out.unlink(missing_ok=True)

    def test_detects_missing_and_unexpected_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "one").write_text("1", encoding="utf-8"); out = root.parent / (root.name + ".json")
            try:
                write_manifest(root, out); (root / "one").unlink()
                with self.assertRaisesRegex(SnapshotError, "file_set_mismatch"): verify_manifest(root, out)
                (root / "two").write_text("2", encoding="utf-8")
                with self.assertRaisesRegex(SnapshotError, "file_set_mismatch"): verify_manifest(root, out)
            finally: out.unlink(missing_ok=True)

    def test_rejects_duplicate_and_traversal_manifest_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "x").write_text("x", encoding="utf-8"); out = root.parent / (root.name + ".json")
            entry = create_manifest(root)["files"][0]
            try:
                for entries in ([entry, entry], [{**entry, "path": "../outside"}]):
                    out.write_text(json.dumps({"schema": SCHEMA, "algorithm": "sha256", "files": entries}), encoding="utf-8")
                    with self.assertRaises(SnapshotError): verify_manifest(root, out)
            finally: out.unlink(missing_ok=True)

    def test_rejects_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as outside:
            root = Path(tmp); target = Path(outside) / "secret"; target.write_text("secret", encoding="utf-8")
            try: (root / "link").symlink_to(target)
            except (OSError, NotImplementedError): self.skipTest("symlinks unavailable")
            with self.assertRaisesRegex(SnapshotError, "symlink"): create_manifest(root)

    def test_rejects_invalid_json_and_schema(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); out = root.parent / (root.name + ".json")
            try:
                out.write_text("{bad json", encoding="utf-8")
                with self.assertRaisesRegex(SnapshotError, "manifest_unreadable"): verify_manifest(root, out)
                out.write_text(json.dumps({"schema": "other", "algorithm": "sha256", "files": []}), encoding="utf-8")
                with self.assertRaisesRegex(SnapshotError, "unsupported"): verify_manifest(root, out)
            finally: out.unlink(missing_ok=True)

    def test_rejects_invalid_size_and_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "x").write_text("x", encoding="utf-8"); out = root.parent / (root.name + ".json")
            entry = create_manifest(root)["files"][0]
            try:
                for bad in ({**entry, "size": True}, {**entry, "sha256": "not-a-digest"}):
                    out.write_text(json.dumps({"schema": SCHEMA, "algorithm": "sha256", "files": [bad]}), encoding="utf-8")
                    with self.assertRaisesRegex(SnapshotError, "invalid_manifest_entry_values"): verify_manifest(root, out)
            finally: out.unlink(missing_ok=True)

    def test_cli_manifest_bytes_have_stable_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); (root / "b").write_text("b", encoding="utf-8"); (root / "a").write_text("a", encoding="utf-8")
            manifest = create_manifest(root)
            self.assertEqual([x["path"] for x in manifest["files"]], ["a", "b"])
            self.assertEqual(canonical_bytes(manifest), canonical_bytes(json.loads(canonical_bytes(manifest))))

if __name__ == "__main__": unittest.main()
