"""Tiny, synthetic-trained DDPM-style image model; NumPy + Python stdlib only."""
from __future__ import annotations
import hashlib
import math
import time
from pathlib import Path
import numpy as np
from .native_media import NativeMediaEngine, encode_png, encode_gif, render_rgb


MODEL_VERSION = "heavenzfire-tiny-ddpm-0.1.0"
MODEL_WIDTH = 16
MODEL_HEIGHT = 16
CHANNELS = 3
TIMESTEPS = 16


def generate_synthetic_dataset(count=96, *, seed=20261226, width=MODEL_WIDTH, height=MODEL_HEIGHT):
    """Generate original geometric training images; no downloaded or licensed corpus."""
    if type(count) is not int or not 8 <= count <= 4096 or (width, height) != (MODEL_WIDTH, MODEL_HEIGHT):
        raise ValueError("dataset count must be 8..4096 and resolution is fixed at 16x16")
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:height, 0:width]
    x = (xx / (width - 1)) * 2.0 - 1.0
    y = (yy / (height - 1)) * 2.0 - 1.0
    images = []
    for index in range(count):
        kind = index % 6
        frequency = rng.uniform(0.8, 2.5)
        phase = rng.uniform(0.0, math.tau)
        if kind == 0:
            field = np.sin((x * frequency + y * frequency * 0.7) * math.pi + phase)
        elif kind == 1:
            field = np.cos(x * frequency * math.pi + phase) * np.sin(y * frequency * math.pi - phase)
        elif kind == 2:
            cx, cy = rng.uniform(-0.4, 0.4, 2)
            field = np.sin(np.sqrt((x - cx) ** 2 + (y - cy) ** 2) * frequency * 8.0 + phase)
        elif kind == 3:
            field = np.tanh((x * math.cos(phase) + y * math.sin(phase)) * frequency * 4.0)
        elif kind == 4:
            field = np.sign(np.sin((x + y) * frequency * 6.0 + phase)) * np.cos((x - y) * frequency * 2.0)
        else:
            cx, cy = rng.uniform(-0.6, 0.6, 2)
            field = np.exp(-((x - cx) ** 2 + (y - cy) ** 2) * frequency * 4.0) * 2.0 - 1.0
        gains = rng.uniform(0.3, 1.0, 3)
        offsets = rng.uniform(-0.15, 0.15, 3)
        image = np.stack([field * gains[c] + offsets[c] for c in range(3)], axis=-1)
        images.append(np.clip(image, -1.0, 1.0).astype(np.float32))
    return np.stack(images, axis=0)


def _time_features(timesteps, total=TIMESTEPS):
    phase = np.asarray(timesteps, dtype=np.float32) / float(total - 1)
    return np.stack((np.sin(2 * math.pi * phase), np.cos(2 * math.pi * phase),
                     np.sin(4 * math.pi * phase), np.cos(4 * math.pi * phase)), axis=1).astype(np.float32)


class TinyDDPM:
    """Small MLP noise predictor trained with the DDPM epsilon objective."""
    def __init__(self, *, seed=20261226, hidden=48, learning_rate=0.001):
        if type(hidden) is not int or not 16 <= hidden <= 256:
            raise ValueError("hidden width must be in 16..256")
        self.hidden = hidden
        self.learning_rate = float(learning_rate)
        self.timesteps = TIMESTEPS
        rng = np.random.default_rng(seed)
        input_size = MODEL_WIDTH * MODEL_HEIGHT * CHANNELS + 4
        output_size = MODEL_WIDTH * MODEL_HEIGHT * CHANNELS
        self.w1 = (rng.standard_normal((input_size, hidden)) * math.sqrt(2.0 / input_size)).astype(np.float32)
        self.b1 = np.zeros(hidden, dtype=np.float32)
        self.w2 = (rng.standard_normal((hidden, output_size)) * math.sqrt(1.0 / hidden)).astype(np.float32)
        self.b2 = np.zeros(output_size, dtype=np.float32)
        self._m = [np.zeros_like(v) for v in (self.w1, self.b1, self.w2, self.b2)]
        self._v = [np.zeros_like(v) for v in (self.w1, self.b1, self.w2, self.b2)]
        self._optimizer_step = 0
        self.betas = np.linspace(0.0001, 0.02, self.timesteps, dtype=np.float32)
        self.alphas = 1.0 - self.betas
        self.alpha_bars = np.cumprod(self.alphas)

    def _forward(self, noisy, t):
        flat = np.asarray(noisy, dtype=np.float32).reshape(len(noisy), -1)
        features = np.concatenate((flat, _time_features(t, self.timesteps)), axis=1)
        hidden = np.tanh(features @ self.w1 + self.b1)
        predicted = (hidden @ self.w2 + self.b2).reshape(noisy.shape)
        return predicted, (features, hidden)

    def loss(self, clean, t, noise):
        alpha_bar = self.alpha_bars[np.asarray(t, dtype=np.int64)]
        noisy = (np.sqrt(alpha_bar)[:, None, None, None] * clean
                 + np.sqrt(1.0 - alpha_bar)[:, None, None, None] * noise)
        predicted, _ = self._forward(noisy, t)
        return float(np.mean((predicted - noise) ** 2))

    def train(self, dataset, *, steps=120, batch_size=16, seed=20261227):
        data = np.asarray(dataset, dtype=np.float32)
        if data.ndim != 4 or data.shape[1:] != (MODEL_HEIGHT, MODEL_WIDTH, CHANNELS):
            raise ValueError("training data must be N x 16 x 16 x 3")
        if type(steps) is not int or not 1 <= steps <= 5000 or type(batch_size) is not int or not 1 <= batch_size <= len(data):
            raise ValueError("invalid training steps or batch size")
        rng = np.random.default_rng(seed)
        probe_ids = rng.integers(0, len(data), size=32)
        probe_clean = data[probe_ids]
        probe_t = rng.integers(0, self.timesteps, size=32)
        probe_noise = rng.standard_normal(probe_clean.shape).astype(np.float32)
        initial_loss = self.loss(probe_clean, probe_t, probe_noise)
        curve = [{"step": 0, "loss": initial_loss}]
        started = time.perf_counter()
        for step in range(1, steps + 1):
            ids = rng.integers(0, len(data), size=batch_size)
            clean = data[ids]
            t = rng.integers(0, self.timesteps, size=batch_size)
            noise = rng.standard_normal(clean.shape).astype(np.float32)
            alpha_bar = self.alpha_bars[t]
            noisy = (np.sqrt(alpha_bar)[:, None, None, None] * clean
                     + np.sqrt(1.0 - alpha_bar)[:, None, None, None] * noise)
            predicted, (features, hidden) = self._forward(noisy, t)
            error = (predicted - noise).reshape(batch_size, -1)
            d_predicted = (2.0 / error.size) * error
            d_w2 = hidden.T @ d_predicted
            d_b2 = d_predicted.sum(axis=0)
            d_hidden = (d_predicted @ self.w2.T) * (1.0 - hidden * hidden)
            d_w1 = features.T @ d_hidden
            d_b1 = d_hidden.sum(axis=0)
            self._optimizer_step += 1
            for index, (parameter, gradient) in enumerate(zip(
                    (self.w1, self.b1, self.w2, self.b2), (d_w1, d_b1, d_w2, d_b2))):
                self._m[index] = 0.9 * self._m[index] + 0.1 * gradient
                self._v[index] = 0.999 * self._v[index] + 0.001 * (gradient * gradient)
                m_hat = self._m[index] / (1.0 - 0.9 ** self._optimizer_step)
                v_hat = self._v[index] / (1.0 - 0.999 ** self._optimizer_step)
                parameter -= self.learning_rate * m_hat / (np.sqrt(v_hat) + 1e-8)
            if step % 20 == 0 or step == steps:
                curve.append({"step": step, "loss": self.loss(probe_clean, probe_t, probe_noise)})
        elapsed = time.perf_counter() - started
        final_loss = curve[-1]["loss"]
        return {"initial_loss": initial_loss, "final_loss": final_loss,
                "loss_reduction_fraction": (initial_loss - final_loss) / max(initial_loss, 1e-12),
                "loss_curve": curve, "training_seconds": elapsed, "steps": steps,
                "batch_size": batch_size, "validation_probe": "fixed_seeded_noise_and_examples"}

    def sample_from_latent(self, latent, *, seed=0):
        x = np.asarray(latent, dtype=np.float32).copy()
        if x.shape != (MODEL_HEIGHT, MODEL_WIDTH, CHANNELS) or not np.isfinite(x).all():
            raise ValueError("latent must be a finite 16x16x3 array")
        rng = np.random.default_rng(seed)
        alpha_previous = np.concatenate((np.array([1.0], dtype=np.float32), self.alpha_bars[:-1]))
        for step in range(self.timesteps - 1, -1, -1):
            t = np.array([step], dtype=np.int64)
            predicted_noise, _ = self._forward(x[None, ...], t)
            x0 = (x - np.sqrt(1.0 - self.alpha_bars[step]) * predicted_noise[0]) / np.sqrt(self.alpha_bars[step])
            x0 = np.clip(x0, -1.0, 1.0)
            if step == 0:
                x = x0
            else:
                beta = self.betas[step]
                alpha = self.alphas[step]
                abar = self.alpha_bars[step]
                abar_prev = alpha_previous[step]
                coef_x0 = beta * np.sqrt(abar_prev) / (1.0 - abar)
                coef_xt = (1.0 - abar_prev) * np.sqrt(alpha) / (1.0 - abar)
                variance = beta * (1.0 - abar_prev) / (1.0 - abar)
                x = coef_x0 * x0 + coef_xt * x + np.sqrt(max(float(variance), 0.0)) * rng.standard_normal(x.shape)
        return np.clip(x, -1.0, 1.0).astype(np.float32)

    @staticmethod
    def to_rgb(image):
        return np.rint((np.clip(image, -1.0, 1.0) + 1.0) * 127.5).astype(np.uint8)

    def save(self, path):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, w1=self.w1, b1=self.b1, w2=self.w2, b2=self.b2,
                            hidden=np.asarray(self.hidden), timesteps=np.asarray(self.timesteps),
                            learning_rate=np.asarray(self.learning_rate), betas=self.betas)

    @classmethod
    def load(cls, path):
        with np.load(path, allow_pickle=False) as saved:
            model = cls(hidden=int(saved["hidden"]), learning_rate=float(saved["learning_rate"]))
            if int(saved["timesteps"]) != TIMESTEPS:
                raise ValueError("unsupported diffusion schedule")
            model.w1 = saved["w1"].astype(np.float32)
            model.b1 = saved["b1"].astype(np.float32)
            model.w2 = saved["w2"].astype(np.float32)
            model.b2 = saved["b2"].astype(np.float32)
            model.betas = saved["betas"].astype(np.float32)
            model.alphas = 1.0 - model.betas
            model.alpha_bars = np.cumprod(model.alphas)
        return model


class NativeMediaDiffusionEngine(NativeMediaEngine):
    """NativeMediaEngine extension that adds synthetic-trained DDPM image/video lanes."""
    VERSION = "0.2.0-tiny-ddpm-synthetic"

    def generate_diffusion_image(self, weights_path, output, *, seed=0):
        started = time.perf_counter()
        model = TinyDDPM.load(weights_path)
        latent = np.random.default_rng(seed).standard_normal((MODEL_HEIGHT, MODEL_WIDTH, CHANNELS)).astype(np.float32)
        sample = model.to_rgb(model.sample_from_latent(latent, seed=seed + 1))
        path = Path(output)
        path.parent.mkdir(parents=True, exist_ok=True)
        encoded = encode_png(sample.tobytes(), MODEL_WIDTH, MODEL_HEIGHT)
        path.write_bytes(encoded)
        v1 = np.frombuffer(render_rgb("NativeMedia v1 comparison", seed, MODEL_WIDTH, MODEL_HEIGHT), dtype=np.uint8)
        sample_flat = sample.reshape(-1)
        return {"path": str(path), "width": MODEL_WIDTH, "height": MODEL_HEIGHT,
                "sha256": hashlib.sha256(encoded).hexdigest(), "model": self.VERSION,
                "sample_mean": float(sample.mean()), "sample_std": float(sample.std()),
                "unique_rgb_triplets": int(np.unique(sample.reshape(-1, 3), axis=0).shape[0]),
                "mean_abs_pixel_difference_from_v1": float(np.mean(np.abs(sample_flat.astype(np.float32) - v1.astype(np.float32)))),
                "distinct_from_v1": sample.tobytes() != v1.tobytes(),
                "generation_seconds": time.perf_counter() - started}

    def generate_diffusion_video(self, weights_path, output, *, seed=0, frames=6, fps=4):
        started = time.perf_counter()
        if type(frames) is not int or not 2 <= frames <= 30:
            raise ValueError("frames must be in 2..30")
        model = TinyDDPM.load(weights_path)
        rng = np.random.default_rng(seed)
        latent_a = rng.standard_normal((MODEL_HEIGHT, MODEL_WIDTH, CHANNELS)).astype(np.float32)
        latent_b = rng.standard_normal((MODEL_HEIGHT, MODEL_WIDTH, CHANNELS)).astype(np.float32)
        rgbs = []
        for index in range(frames):
            fraction = index / (frames - 1)
            latent = (1.0 - fraction) * latent_a + fraction * latent_b
            image = model.to_rgb(model.sample_from_latent(latent, seed=seed + 1000 + index))
            rgbs.append(image.tobytes())
        path = Path(output)
        path.parent.mkdir(parents=True, exist_ok=True)
        gif = encode_gif(rgbs, MODEL_WIDTH, MODEL_HEIGHT, fps)
        path.write_bytes(gif)
        return {"gif": str(path), "frames": frames, "width": MODEL_WIDTH, "height": MODEL_HEIGHT,
                "fps": fps, "bytes": len(gif), "sha256": hashlib.sha256(gif).hexdigest(),
                "model": self.VERSION, "temporal_method": "linear interpolation between two diffusion initial latents",
                "generation_seconds": time.perf_counter() - started}
