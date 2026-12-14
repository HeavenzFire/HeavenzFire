import tempfile
import unittest
from pathlib import Path

from src.oasis.sigil_catalog import SigilCatalog, SigilCatalogError


class SigilCatalogTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parents[1] / "docs" / "identity" / "sigils"
        self.catalog = SigilCatalog(self.root / "registry.json")

    def test_lists_all_11_and_resolves_canonical_sophia(self):
        self.assertEqual(len(self.catalog.list()), 11)
        self.assertEqual(self.catalog.get("sophia")["name"], "Sophia")
        self.assertEqual(self.catalog.get("lilith")["name"], "Lilith")

    def test_reads_local_svg_master_without_network(self):
        svg = self.catalog.read_svg("sophia")
        self.assertIn('viewBox="0 0 100 100"', svg)
        self.assertIn('stroke="currentColor"', svg)

    def test_unknown_id_is_rejected(self):
        with self.assertRaises(KeyError):
            self.catalog.get("../registry")

    def test_asset_path_mapping_tamper_is_rejected(self):
        import json
        with tempfile.TemporaryDirectory() as tmp:
            temp = Path(tmp)
            (temp / "assets").mkdir()
            payload = {
                "registry_id": "HF-SIGIL-REGISTRY-W3-1",
                "schema_version": "1.0.0",
                "sigils": [{"id": "sophia", "asset": "../secret.svg"}],
            }
            manifest = temp / "registry.json"
            manifest.write_text(json.dumps(payload), encoding="utf-8")
            with self.assertRaises(SigilCatalogError):
                SigilCatalog(manifest)


if __name__ == "__main__":
    unittest.main()
