import json
import tempfile
import unittest
from pathlib import Path

from src.oasis import OASISBridge, OASISExperience, OsirisChamber
from src.oasis.generation import GenerationManager

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"\x00" * 32


class OsirisChamberTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.library = self.base / "library"
        self.library.mkdir()
        self.bridge = OASISBridge([self.library], self.base / "bridge-state")
        manager = GenerationManager(self.bridge, self.library, self.base / "generation-state")
        self.experience = OASISExperience(self.bridge, manager)
        self.chamber = OsirisChamber(self.experience)

    def tearDown(self):
        self.tmp.cleanup()

    def test_requires_the_oasis_experience_boundary(self):
        with self.assertRaises(TypeError):
            OsirisChamber(object())

    def test_manifest_is_deterministic_and_honest_about_capabilities(self):
        first = self.chamber.manifest()
        second = self.chamber.manifest()
        self.assertEqual(first, second)
        self.assertEqual(first["schema"], "heavenzfire.oasis.osiris-chamber.v1")
        self.assertEqual(first["mode"], "local-only")
        self.assertFalse(first["network_access_by_chamber"])
        self.assertFalse(first["telemetry"])
        self.assertFalse(first["live_model"])
        self.assertFalse(first["renderer"])
        self.assertEqual(
            [stage["id"] for stage in first["stages"]],
            ["threshold", "mirrors", "threads", "weighing", "return"],
        )
        self.assertEqual(first["symbolism"]["glyph_exactness"], "unverified")
        first["stages"].clear()
        self.assertEqual(len(self.chamber.manifest()["stages"]), 5)

    def test_wall_and_search_are_backed_by_oasis_and_hide_absolute_paths(self):
        path = self.library / "chamber.png"
        path.write_bytes(PNG)
        record = self.bridge.ingest(path)
        wall = self.chamber.wall(limit=1)
        self.assertEqual(wall[0]["image_id"], record.image_id)
        self.assertEqual(self.chamber.search("chamber.png")[0]["sha256"], record.sha256)
        encoded = json.dumps(wall)
        self.assertNotIn("cache_path", encoded)
        self.assertNotIn(self.base.as_posix(), encoded)

    def test_verified_open_uses_the_oasis_verified_handle(self):
        path = self.library / "verified.png"
        path.write_bytes(PNG)
        record = self.bridge.ingest(path)
        with self.chamber.open_verified(record.image_id) as stream:
            self.assertEqual(stream.read(), PNG)

    def test_cache_integrity_is_delegated_to_oasis(self):
        path = self.library / "integrity.png"
        path.write_bytes(PNG)
        record = self.bridge.ingest(path)
        Path(record.cache_path).write_bytes(b"corrupt")
        report = self.chamber.verify_cache()
        self.assertEqual(report.corrupt, 1)
        repaired = self.chamber.verify_cache(repair=True)
        self.assertTrue(repaired.healthy)


if __name__ == "__main__":
    unittest.main()
