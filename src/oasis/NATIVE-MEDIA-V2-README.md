# OASIS Native Media v2 — tiny synthetic-trained diffusion

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire  
Base: NativeMediaEngine 0.1.0-procedural, extended from main 7696acf3b779714d85439353fb422ca30708d440  
Model: heavenzfire-tiny-ddpm-0.1.0  
Runtime: NumPy + Python standard library. No pretrained weights, external training data, external inference, telemetry, or application network client.

## Implementation

The model is a small DDPM-style epsilon predictor trained from scratch on 96 original synthetic 16x16 RGB geometric images produced by the in-repository generator. It uses a 48-unit MLP, 16 diffusion timesteps, NumPy Adam, and 120 optimizer steps. Training source, dataset generator, loss curve, weights, sample, and video provenance are exported in CI.

NativeMediaDiffusionEngine extends the existing NativeMediaEngine, retaining v1 and adding 16x16 diffusion samples. GIF video is produced by linearly interpolating two diffusion initial latents and invoking the existing GIF encoder. It is not learned temporal dynamics.

## CI and dependency policy

CI uses the exact pinned dependency provisioning already proven by merged Gyroid QAVE CI: Python 3.12 with numpy==2.2.6 and scipy==1.15.3. Dependency installation is isolated in its own setup step. Training and test code has no network client; tests patch socket connection entry points to fail on attempted egress. No dataset or model downloads occur. The CI artifact contains NPZ weights, JSON provenance, PNG sample, and GIF.

Tests require at least 5% reduction on the same fixed validation probe, verify deterministic sampling and weight round-trip, check PNG/GIF validity, check a measurable pixel difference from v1, verify the provenance and artifact hashes, and exercise the no-egress guard.

## Honest capability ledger

- Tiny, synthetic-trained, 16x16 RGB model only.
- Not photorealistic, not semantic text-to-image, not a foundation model, and not Sora-equivalent.
- No prompt semantic encoder; seeded latent variation controls sample diversity.
- GIF frames use latent interpolation, not a learned temporal model.

## Scale-up path (estimates, not quotes)

1. Improve synthetic coverage and held-out evaluation: CPU-scale, no external data.
2. Add a compact convolutional denoiser at 32–64 px: estimated 8–32 GB RAM and 1–4 GPU-hours per experiment; $0 on suitable existing hardware, otherwise roughly $1–$20 per run on low-cost rented accelerators (not authorized or spent).
3. Add a compact latent encoder and larger denoiser: estimated 8–24 GB VRAM, 100–1,000 GPU-hours, and 10k–100k rights-cleared images; roughly $100–$5,000 compute plus data acquisition/legal costs.
4. Semantic conditioning and competitive quality require a much larger licensed corpus, text/image encoder training, and substantially more compute; cost may reach $100k–millions. No spending or data acquisition is authorized.

All resource and cost figures are estimates, not quotes or commitments.
