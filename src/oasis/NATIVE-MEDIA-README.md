# OASIS Native Media — procedural v1

**Attribution:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Model:** NativeMediaEngine 0.1.0-procedural  
**Dependencies:** Python standard library only; no model downloads, external inference, or network client.

## What exists

This extends the existing OASIS local image library and generation-job lifecycle with an in-repository, prompt/seed-conditioned procedural renderer. The renderer hashes the prompt into stable palette/scale parameters, combines deterministic seeded geometric fields, and evolves a shared latent composition with bounded sinusoidal drift across frames. It writes PNG files using struct/zlib and assembles GIF89a files using an in-repo palette quantizer and LZW encoder.

This is an original procedural graphics engine, **not a trained neural network, diffusion model, or learned text encoder**. A NativeImageProvider adapter also plugs this engine into OASIS's existing durable GenerationManager: OASIS retains its idempotent job state, output-root containment, atomic writes, media-signature checks, and SHA-256 library import. Video frame/GIF export remains a direct engine operation in v1. Prompt conditioning is deterministic hash conditioning: text changes palette/geometry parameters, but it does not understand natural-language semantics. The seed is reproducible for the same engine version and parameters.

## Quick start

    python -m src.oasis.native_media_cli image --prompt "violet geometric garden" --seed 42 --width 128 --height 128 --output out/image.png

    python -m src.oasis.native_media_cli video --prompt "slow drifting nebula" --seed 42 --fps 6 --duration 2 --output-dir out/clip

Video writes numbered PNG frames and animation.gif. The --frames option overrides the count derived from fps × duration.

    python -m src.oasis.native_media_cli serve --host 127.0.0.1 --port 8798 --output-dir out/http

HTTP endpoints: GET /health, POST /generate/image, POST /generate/video. POST requires JSON and X-HeavenzFire-Consent: yes. Host and Origin are restricted to loopback and the server's own port. Binding to a non-loopback address is rejected. No authentication for other local processes is claimed.

## Capability ledger

| Capability | v1 status |
|---|---|
| Image output | PNG RGB, 16–512 px per side |
| Video output | PNG frame sequence + animated GIF89a |
| Video controls | 1–30 fps; 0.1–10 s; 2–120 frames |
| Conditioning | Prompt SHA-256 + signed 64-bit seed |
| Reproducibility | Exact bytes for same prompt, seed, dimensions, frame count, and version |
| Dependencies | Python standard library only |
| Network / telemetry | No network client or telemetry in generator; CI test denies socket connect during generation |
| Model class | Deterministic procedural renderer; no trained weights |
| Quality | Abstract procedural compositions; no semantic scene understanding or photorealism |

### Known limitations

- No natural-language comprehension, object identity, text rendering, anatomy fidelity, photographic detail, camera physics, or physically based lighting.
- GIF uses a fixed 3-3-2 palette, so gradients/banding are visible; audio is unsupported.
- Frame motion is small deterministic drift, not learned motion or a physics engine.
- Suitable for generative-art primitives, reproducible test assets, and pipeline validation—not product photography, medical imagery, or production video.

## Photorealism roadmap (ranked; estimates, not quotes)

1. **Rights-cleared dataset and provenance pipeline.** Define permitted domains, consent/licensing, deduplication, safety filtering, and opt-out/removal records. Estimate: $0–$25k for a small curated pilot; larger licensed corpora can cost substantially more.
2. **Train a compact latent-diffusion baseline.** Establish tokenizer/text encoder, VAE, U-Net/DiT denoiser, scheduler, evaluation set, and reproducible training. Estimate: $5k–$50k compute for an experimental run; meaningful quality work may require $50k–$500k+ compute and iteration.
3. **Scale only after evaluation.** Train larger text/image encoders and latent denoisers; measure prompt adherence, composition, artifacts, diversity, and safety on a held-out licensed set. Estimate: hundreds of thousands to millions of dollars for competitive-scale development, depending on model size and data rights.
4. **Video model research.** Add temporal latent consistency, motion conditioning, temporal attention, and video-specific licensed data; measure flicker and motion coherence independently. This is a separate substantial data/compute program.

No third-party pretrained weights or datasets are downloaded or used in this packet. Cost figures are broad planning estimates, not quotes; staff, legal review, and operations are excluded.

## Verification

    python -m unittest discover -s tests -p 'test_oasis_native_media.py' -v
    python -m src.oasis.native_media_cli --help

CI records timing and output sizes at 96×96 on its runner. These measurements are machine-specific and must not be generalized to Zach's hardware. Passing tests establish file-format and software-contract behavior, not visual quality, security certification, or commercial-model equivalence.
