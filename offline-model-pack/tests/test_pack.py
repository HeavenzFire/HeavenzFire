import hashlib, json, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pack

class CatalogTests(unittest.TestCase):
    def test_catalog_is_offline_and_has_models(self):
        data = pack.load_catalog()
        self.assertTrue(data["policy"]["self_hosted_only"])
        self.assertFalse(data["policy"]["automatic_downloads"])
        self.assertGreaterEqual(len(data["models"]), 4)
    def test_rejects_remote_api(self):
        with self.assertRaises(ValueError): pack.local_api_tags("https://example.com")
    def test_rejects_unsafe_tag(self):
        with self.assertRaises(ValueError): pack.manifest_path("../escape:latest", Path("/tmp"))

class IntegrityTests(unittest.TestCase):
    def test_verifies_manifest_and_blob_hashes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); content = b"fixture model data"; digest = hashlib.sha256(content).hexdigest()
            (root / "blobs").mkdir(); (root / "blobs" / f"sha256-{digest}").write_bytes(content)
            manifest = {"config":{"digest":f"sha256:{digest}"},"layers":[{"digest":f"sha256:{digest}"}]}
            raw = json.dumps(manifest, separators=(",", ":")).encode()
            target = root / "manifests/registry.ollama.ai/library/demo/latest"
            target.parent.mkdir(parents=True); target.write_bytes(raw)
            api = {"demo:latest":{"digest":"sha256:" + hashlib.sha256(raw).hexdigest()}}
            result = pack.verify_local_model("demo:latest", api, root)
            self.assertTrue(result["ok"], result["errors"]); self.assertEqual(result["blobs_checked"], 2)
    def test_detects_tampered_blob(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); expected = hashlib.sha256(b"original").hexdigest()
            (root / "blobs").mkdir(); (root / "blobs" / f"sha256-{expected}").write_bytes(b"tampered")
            raw = json.dumps({"config":{"digest":f"sha256:{expected}"},"layers":[]}).encode()
            target = root / "manifests/registry.ollama.ai/library/demo/latest"
            target.parent.mkdir(parents=True); target.write_bytes(raw)
            api = {"demo:latest":{"digest":"sha256:" + hashlib.sha256(raw).hexdigest()}}
            result = pack.verify_local_model("demo:latest", api, root)
            self.assertFalse(result["ok"])
            self.assertTrue(any("hash mismatch" in e for e in result["errors"]))

if __name__ == "__main__": unittest.main()
