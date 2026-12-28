"""Train and export the tiny synthetic-only DDPM model without application network access."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from .native_media_diffusion import (
    MODEL_VERSION, MODEL_HEIGHT, MODEL_WIDTH, CHANNELS, TinyDDPM,
    generate_synthetic_dataset, NativeMediaDiffusionEngine,
)


def train_and_export(output_dir, *, seed=20261226, steps=120):
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    dataset = generate_synthetic_dataset(96, seed=seed)
    dataset_sha256 = hashlib.sha256(dataset.tobytes()).hexdigest()
    model = TinyDDPM(seed=seed)
    metrics = model.train(dataset, steps=steps, batch_size=16, seed=seed + 1)
    if metrics["final_loss"] >= metrics["initial_loss"] * 0.95:
        raise RuntimeError("fixed-probe denoising loss did not decrease by at least 5 percent")
    weights = output / "native-media-v2-weights.npz"
    model.save(weights)
    weights_sha256 = hashlib.sha256(weights.read_bytes()).hexdigest()

    loaded = TinyDDPM.load(weights)
    latent = np.random.default_rng(seed + 4).standard_normal(
        (MODEL_HEIGHT, MODEL_WIDTH, CHANNELS)).astype(np.float32)
    deterministic_a = loaded.sample_from_latent(latent, seed=seed + 5)
    deterministic_b = loaded.sample_from_latent(latent, seed=seed + 5)
    deterministic = bool(np.array_equal(deterministic_a, deterministic_b))
    if not deterministic:
        raise RuntimeError("same latent and seed produced different diffusion samples")
    deterministic_sha256 = hashlib.sha256(deterministic_a.tobytes()).hexdigest()

    engine = NativeMediaDiffusionEngine()
    image = engine.generate_diffusion_image(weights, output / "sample.png", seed=seed + 2)
    video = engine.generate_diffusion_video(
        weights, output / "latent-interpolation.gif", seed=seed + 3, frames=6, fps=4)
    source = Path(__file__).with_name("native_media_diffusion.py")
    provenance = {
        "schema": "heavenzfire.native-media.diffusion-provenance.v1",
        "attribution": "Zachary Dakota Hulse, a.k.a. HeavenzFire",
        "model": MODEL_VERSION,
        "model_class": "tiny DDPM-style epsilon predictor",
        "training_data": {
            "origin": "procedurally generated in-repository geometric patterns",
            "rights": "original synthetic data; no external dataset or training-data downloads",
            "count": len(dataset), "resolution": "16x16 RGB",
            "generator_seed": seed, "dataset_sha256": dataset_sha256,
        },
        "training": {
            "seed": seed, "steps": steps, "batch_size": 16, "hidden_width": model.hidden,
            "timesteps": model.timesteps, "optimizer": "NumPy Adam",
            "learning_rate": model.learning_rate, **metrics,
        },
        "weights": {"file": weights.name, "sha256": weights_sha256},
        "determinism": {
            "same_latent_same_seed": deterministic,
            "sample_sha256": deterministic_sha256,
        },
        "sample": image,
        "video": video,
        "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "network_policy": (
            "no application network client, telemetry, or data egress; "
            "CI provisions pinned runtime dependencies in a separate setup step"
        ),
        "capability_boundary": (
            "tiny synthetic-trained model; not photorealistic, semantic, or Sora-equivalent"
        ),
    }
    manifest = output / "provenance.json"
    manifest.write_text(json.dumps(provenance, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "status": "trained", "weights": str(weights), "weights_sha256": weights_sha256,
        "initial_loss": metrics["initial_loss"], "final_loss": metrics["final_loss"],
        "loss_reduction_fraction": metrics["loss_reduction_fraction"],
        "loss_curve": metrics["loss_curve"], "training_seconds": metrics["training_seconds"],
        "sample": image, "video": video, "determinism": provenance["determinism"],
        "provenance": str(manifest),
    }, sort_keys=True))
    return provenance


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", default="build/native-media-v2")
    parser.add_argument("--seed", type=int, default=20261226)
    parser.add_argument("--steps", type=int, default=120)
    args = parser.parse_args()
    train_and_export(args.output_dir, seed=args.seed, steps=args.steps)


if __name__ == "__main__":
    main()
