import json
import tempfile
import unittest
from pathlib import Path
from src.oasis import SigilCatalog, SigilCatalogError

class SigilCatalogTests(unittest.TestCase):
    def test_default_registry_lists_eleven_recovered_masters(self):
        catalog = SigilCatalog()
        self.assertEqual(catalog.registry_id, "HF-SIGIL-REGISTRY-W3-2")
        self.assertEqual(len(catalog.list()), 11)
        self.assertEqual(catalog.get("sophia")["displayName"], "Sophia")

    def test_reads_svg_and_checks_manifest_path_parity(self):
        svg = SigilCatalog().read_svg("sophia")
        self.assertIn('viewBox="0 0 100 100"', svg)
        self.assertIn("currentColor", svg)

    def test_unknown_id_is_rejected(self):
        with self.assertRaises(KeyError):
            SigilCatalog().get("not-a-sigil")

    def test_path_traversal_mapping_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "assets").mkdir()
            payload = {"registryId":"HF-SIGIL-REGISTRY-W3-2","schemaVersion":"1.0.0",
                "collections":[{"collectionId":"queens-pantheon","records":[
                    {"id":"sophia","artwork":{"svg":"../escape.svg"}}]}]}
            manifest = root / "registry.json"
            manifest.write_text(json.dumps(payload), encoding="utf-8")
            with self.assertRaises(SigilCatalogError):
                SigilCatalog(manifest)

    def test_symlink_asset_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            assets = root / "assets"
            assets.mkdir()
            target = root / "target.svg"
            target.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M1 1"/></svg>', encoding="utf-8")
            (assets / "sophia.svg").symlink_to(target)
            payload = {"registryId":"HF-SIGIL-REGISTRY-W3-2","schemaVersion":"1.0.0",
                "collections":[{"collectionId":"queens-pantheon","records":[
                    {"id":"sophia","artwork":{"svg":"assets/sophia.svg","geometry":{"path_d":"M1 1"}}}]}]}
            manifest = root / "registry.json"
            manifest.write_text(json.dumps(payload), encoding="utf-8")
            with self.assertRaises(SigilCatalogError):
                SigilCatalog(manifest).read_svg("sophia")

if __name__ == "__main__":
    unittest.main()
