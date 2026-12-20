import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from heavenzfire_edge_ai.runtime import (
    EdgeInference, EnergyBudget, ModelPackageError, aggregate_updates,
    install_signed_model, load_model,
)

MODEL = {"weights": [[1, -2], [3, 4]], "scales": [0.5, 0.25], "bias": [0.0, 1.0]}
MODEL_BYTES = json.dumps(MODEL, separators=(",", ":")).encode()


class InferenceTests(unittest.TestCase):
    def test_tiny_int8_inference(self):
        model = load_model(MODEL_BYTES)
        self.assertEqual(EdgeInference(model).predict([2, 1]), [0.0, 3.5])

    def test_rejects_bad_shape_and_nonfinite_input(self):
        with self.assertRaises(ModelPackageError):
            load_model(b'{"weights":[[1],[2,3]],"scales":[1,1],"bias":[0,0]}')
        with self.assertRaises(ValueError):
            EdgeInference(load_model(MODEL_BYTES)).predict([float("nan"), 0])

    def test_energy_budget_enforces_cap(self):
        budget = EnergyBudget(10)
        self.assertTrue(budget.consume(6.5))
        self.assertFalse(budget.consume(4))
        self.assertAlmostEqual(budget.remaining_mj, 3.5)
        budget.reset()
        self.assertEqual(budget.used_mj, 0)


class FederatedTests(unittest.TestCase):
    def test_clips_and_aggregates_without_examples(self):
        result = aggregate_updates([[3, 4], [0, 0], [0, 0]], clip_norm=1)
        self.assertAlmostEqual(result[0], 0.2)
        self.assertAlmostEqual(result[1], 0.2666666667)

    def test_minimum_clients_and_dimension_checks(self):
        with self.assertRaises(ValueError):
            aggregate_updates([[1, 2]], min_clients=2)
        with self.assertRaises(ValueError):
            aggregate_updates([[1], [1, 2]], min_clients=2)

    def test_optional_noise_is_reproducible(self):
        a = aggregate_updates([[0], [0]], min_clients=2, noise_stddev=0.1, seed=7)
        b = aggregate_updates([[0], [0]], min_clients=2, noise_stddev=0.1, seed=7)
        self.assertEqual(a, b)


class SignedOtaTests(unittest.TestCase):
    def test_signed_model_install_and_tamper_rejection(self):
        try:
            from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
            from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        except ImportError:
            self.skipTest("cryptography not installed")
        private = Ed25519PrivateKey.generate()
        public = private.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        manifest = {"version": 1, "sha256": hashlib.sha256(MODEL_BYTES).hexdigest(),
                    "format": "hf-int8-linear-json-v1"}
        canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode()
        signature = private.sign(canonical)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "model.json"
            result = install_signed_model(MODEL_BYTES, manifest, signature, public, path)
            self.assertTrue(result["verified"])
            self.assertEqual(path.read_bytes(), MODEL_BYTES)
            with self.assertRaises(ModelPackageError):
                install_signed_model(MODEL_BYTES + b" ", manifest, signature, public, path,
                                     current_version=1)
            self.assertEqual(path.read_bytes(), MODEL_BYTES)

    def test_rejects_downgrade_before_install(self):
        manifest = {"version": 1, "sha256": hashlib.sha256(MODEL_BYTES).hexdigest(),
                    "format": "hf-int8-linear-json-v1"}
        with self.assertRaisesRegex(ModelPackageError, "not newer"):
            install_signed_model(MODEL_BYTES, manifest, b"", b"", "unused",
                                 current_version=1)

    def test_rejects_invalid_signature_without_touching_existing_model(self):
        try:
            from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
            from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        except ImportError:
            self.skipTest("cryptography not installed")
        private = Ed25519PrivateKey.generate()
        public = private.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        manifest = {"version": 2, "sha256": hashlib.sha256(MODEL_BYTES).hexdigest(),
                    "format": "hf-int8-linear-json-v1"}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "model.json"
            path.write_bytes(b"previous-good-model")
            with self.assertRaisesRegex(ModelPackageError, "signature"):
                install_signed_model(MODEL_BYTES, manifest, b"bad-signature", public, path,
                                     current_version=1)
            self.assertEqual(path.read_bytes(), b"previous-good-model")


if __name__ == "__main__":
    unittest.main()
