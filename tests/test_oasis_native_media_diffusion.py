import hashlib, socket, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from src.oasis.native_media_diffusion import (TinyDDPM, NativeMediaDiffusionEngine,
    generate_synthetic_dataset)
from src.oasis.native_media_train import train_and_export


class NativeMediaDiffusionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.dataset = generate_synthetic_dataset(64, seed=20261226)

    def tearDown(self):
        self.tmp.cleanup()

    def _trained(self):
        model = TinyDDPM(seed=20261226)
        metrics = model.train(self.dataset, steps=120, batch_size=16, seed=20261227)
        self.assertLess(metrics["final_loss"], metrics["initial_loss"] * 0.95)
        return model, metrics

    def test_training_loss_decreases_and_dataset_is_reproducible(self):
        _, metrics = self._trained()
        self.assertGreater(metrics["loss_reduction_fraction"], 0.05)
        self.assertEqual(metrics["loss_curve"][0]["step"], 0)
        self.assertEqual(metrics["loss_curve"][-1]["step"], 120)
        self.assertTrue(np.isfinite([item["loss"] for item in metrics["loss_curve"]]).all())
        repeated = generate_synthetic_dataset(64, seed=20261226)
        self.assertEqual(hashlib.sha256(self.dataset.tobytes()).hexdigest(),
                         hashlib.sha256(repeated.tobytes()).hexdigest())

    def test_weights_round_trip_and_sampling_determinism(self):
        model, _ = self._trained()
        weights = self.root / "weights.npz"
        model.save(weights)
        loaded = TinyDDPM.load(weights)
        latent = np.random.default_rng(99).standard_normal((16, 16, 3)).astype(np.float32)
        a = loaded.sample_from_latent(latent, seed=101)
        b = loaded.sample_from_latent(latent, seed=101)
        self.assertTrue(np.array_equal(a, b))
        self.assertEqual(a.shape, (16, 16, 3))
        self.assertTrue(np.isfinite(a).all())

    def test_diffusion_output_is_distinct_from_v1_and_encodes_png_gif(self):
        model, _ = self._trained()
        weights = self.root / "weights.npz"
        model.save(weights)
        engine = NativeMediaDiffusionEngine()
        image = engine.generate_diffusion_image(weights, self.root / "sample.png", seed=42)
        png = (self.root / "sample.png").read_bytes()
        self.assertEqual(png[:8], bytes([137, 80, 78, 71, 13, 10, 26, 10]))
        self.assertTrue(image["distinct_from_v1"])
        self.assertGreater(image["sample_std"], 0.0)
        self.assertGreater(image["mean_abs_pixel_difference_from_v1"], 0.0)
        video = engine.generate_diffusion_video(weights, self.root / "clip.gif", seed=43, frames=6, fps=4)
        gif = (self.root / "clip.gif").read_bytes()
        self.assertEqual(gif[:6], b"GIF89a")
        self.assertEqual(gif.count(bytes([33, 249, 4])), 6)
        self.assertEqual(video["frames"], 6)

    def test_ci_export_contains_weights_provenance_sample_and_timing(self):
        provenance = train_and_export(self.root / "export", seed=20261226, steps=120)
        root = self.root / "export"
        weights = root / "native-media-v2-weights.npz"
        self.assertTrue(weights.is_file() and (root / "provenance.json").is_file())
        self.assertTrue((root / "sample.png").is_file() and (root / "latent-interpolation.gif").is_file())
        self.assertEqual(hashlib.sha256(weights.read_bytes()).hexdigest(), provenance["weights"]["sha256"])
        self.assertTrue(provenance["determinism"]["same_latent_same_seed"])
        self.assertEqual(len(provenance["training"]["loss_curve"]), 7)
        self.assertLess(provenance["training"]["final_loss"], provenance["training"]["initial_loss"] * 0.95)
        self.assertEqual((provenance["sample"]["width"], provenance["sample"]["height"]), (16, 16))
        self.assertGreater(provenance["sample"]["unique_rgb_triplets"], 1)
        self.assertTrue(provenance["sample"]["distinct_from_v1"])
        self.assertEqual(provenance["video"]["frames"], 6)
        self.assertGreater(provenance["training"]["training_seconds"], 0)
        self.assertGreater(provenance["sample"]["generation_seconds"], 0)
        self.assertGreater(provenance["video"]["generation_seconds"], 0)

    def test_no_network_egress_during_dataset_training_and_sampling(self):
        def denied(*args, **kwargs):
            raise AssertionError("diffusion lane attempted a network connection")
        with patch.object(socket.socket, "connect", denied), patch.object(socket, "create_connection", denied):
            data = generate_synthetic_dataset(32, seed=5)
            model = TinyDDPM(seed=5)
            metrics = model.train(data, steps=20, batch_size=8, seed=6)
            self.assertLess(metrics["final_loss"], metrics["initial_loss"])
            latent = np.random.default_rng(7).standard_normal((16, 16, 3)).astype(np.float32)
            self.assertTrue(np.isfinite(model.sample_from_latent(latent, seed=8)).all())


if __name__ == "__main__":
    unittest.main()
