import hashlib, json, socket, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from src.oasis.native_media import render_rgb
from src.oasis.native_media_diffusion import (TinyDDPM, NativeMediaDiffusionEngine,
    generate_synthetic_dataset, MODEL_WIDTH, MODEL_HEIGHT)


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

    def test_training_loss_decreases_and_provenance_is_reproducible(self):
        model, metrics = self._trained()
        self.assertGreater(metrics["loss_reduction_fraction"], 0.05)
        self.assertEqual(metrics["loss_curve"][0]["step"], 0)
        self.assertEqual(metrics["loss_curve"][-1]["step"], 120)
        self.assertTrue(np.isfinite([p for item in metrics["loss_curve"] for p in [item["loss"]]]).all())
        self.assertEqual(hashlib.sha256(self.dataset.tobytes()).hexdigest(),
                         hashlib.sha256(generate_synthetic_dataset(64, seed=20261226).tobytes()).hexdigest())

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
        self.assertEqual(png[:8], b"\\x89PNG\\r\\n\\x1a\\n")
        self.assertTrue(image["distinct_from_v1"])
        self.assertGreater(image["sample_std"], 0.0)
        video = engine.generate_diffusion_video(weights, self.root / "clip.gif", seed=43, frames=6, fps=4)
        gif = (self.root / "clip.gif").read_bytes()
        self.assertEqual(gif[:6], b"GIF89a")
        self.assertEqual(gif.count(b"\\x21\\xf9\\x04"), 6)
        self.assertEqual(video["frames"], 6)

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
