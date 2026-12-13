import json
import tempfile
import unittest
from pathlib import Path

from src.oasis import OASISBridge, UnsafePath, UnsupportedImage

# Signature fixture: format identification only, not a fully decoded image.
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00" * 32


class OASISBridgeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.library = self.base / "library"
        self.library.mkdir()
        self.state = self.base / "state"
        self.bridge = OASISBridge([self.library], self.state)

    def tearDown(self):
        self.tmp.cleanup()

    def write_png(self, name="one.png", data=PNG):
        path = self.library / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def test_ingest_hashes_and_caches_without_mutating_source(self):
        path = self.write_png()
        original = path.read_bytes()
        record = self.bridge.ingest(path)
        self.assertEqual(record.media_type, "image/png")
        self.assertEqual(Path(record.cache_path).read_bytes(), original)
        self.assertEqual(path.read_bytes(), original)
        self.assertEqual(record.provenance["method"], "local-file-ingest")
        self.assertEqual(record.provenance["transformations"], [])

    def test_duplicate_content_deduplicates_cache(self):
        a = self.bridge.ingest(self.write_png("a.png"))
        b = self.bridge.ingest(self.write_png("b.png"))
        self.assertEqual(a.image_id, b.image_id)
        self.assertEqual(self.bridge.stats()["images"], 1)
        self.assertEqual(len(self.bridge.get(a.image_id).provenance["sources"]), 2)

    def test_search_tag_wall_and_pagination(self):
        a = self.bridge.ingest(self.write_png("a.png"))
        self.bridge.ingest(self.write_png("nested/b.png", PNG + b"extra"))
        self.bridge.tag(a.image_id, "family")
        self.assertEqual(len(self.bridge.search("a.png")), 1)
        self.assertEqual(len(self.bridge.search(tag="FAMILY")), 1)
        self.assertEqual(len(self.bridge.wall(limit=1)), 1)
        self.assertEqual(len(self.bridge.wall(limit=1, offset=1)), 1)

    def test_rejects_signature_spoof_and_outside_path(self):
        bad = self.library / "spoof.png"
        bad.write_bytes(b"not a png")
        with self.assertRaises(UnsupportedImage):
            self.bridge.ingest(bad)
        outside = self.base / "outside.png"
        outside.write_bytes(PNG)
        with self.assertRaises(UnsafePath):
            self.bridge.ingest(outside)

    def test_symlink_is_rejected(self):
        target = self.write_png()
        link = self.library / "linked.png"
        try:
            link.symlink_to(target)
        except (OSError, NotImplementedError):
            self.skipTest("symlink creation unavailable")
        with self.assertRaises(UnsafePath):
            self.bridge.ingest(link)

    def test_cache_corruption_is_detected_and_repaired(self):
        record = self.bridge.ingest(self.write_png())
        Path(record.cache_path).write_bytes(b"corrupt")
        report = self.bridge.verify_cache()
        self.assertEqual(report.corrupt, 1)
        repaired = self.bridge.verify_cache(repair=True)
        self.assertEqual(repaired.valid, 1)
        self.assertTrue(repaired.healthy)
        self.assertEqual(Path(record.cache_path).read_bytes(), PNG)

    def test_missing_cache_is_detected_and_repaired(self):
        record = self.bridge.ingest(self.write_png())
        Path(record.cache_path).unlink()
        report = self.bridge.verify_cache()
        self.assertEqual(report.missing, 1)
        repaired = self.bridge.verify_cache(repair=True)
        self.assertTrue(repaired.healthy)

    def test_cache_object_symlink_is_replaced_not_followed(self):
        record = self.bridge.ingest(self.write_png())
        cache = Path(record.cache_path)
        outside = self.base / "outside-cache-target"
        outside.write_bytes(b"must remain untouched")
        cache.unlink()
        try:
            cache.symlink_to(outside)
        except (OSError, NotImplementedError):
            self.skipTest("symlink creation unavailable")
        with self.assertRaises(Exception):
            with self.bridge.open_verified(record.image_id):
                pass
        self.bridge.ingest(self.library / "one.png")
        self.assertFalse(cache.is_symlink())
        self.assertEqual(cache.read_bytes(), PNG)
        self.assertEqual(outside.read_bytes(), b"must remain untouched")

    def test_verified_open_returns_same_verified_handle(self):
        record = self.bridge.ingest(self.write_png())
        with self.bridge.open_verified(record.image_id) as stream:
            self.assertEqual(stream.read(), PNG)
        Path(record.cache_path).write_bytes(b"tampered")
        with self.assertRaises(Exception):
            with self.bridge.open_verified(record.image_id):
                pass

    def test_scan_ignores_non_images_and_indexes_nested_images(self):
        self.write_png()
        (self.library / "notes.txt").write_text("not an image")
        self.write_png("nested/two.png", PNG + b"two")
        result = self.bridge.scan()
        self.assertEqual(len(result), 2)

    def test_manifest_is_machine_path_free_and_declares_privacy(self):
        self.bridge.ingest(self.write_png())
        manifest = self.bridge.export_manifest()
        encoded = json.dumps(manifest)
        self.assertFalse(manifest["network_access"])
        self.assertFalse(manifest["telemetry"])
        self.assertNotIn(str(self.base), encoded)

    def test_rejects_invalid_paging_and_tags(self):
        with self.assertRaises(ValueError):
            self.bridge.search(limit=0)
        record = self.bridge.ingest(self.write_png())
        with self.assertRaises(ValueError):
            self.bridge.tag(record.image_id, "\n")


if __name__ == "__main__":
    unittest.main()
