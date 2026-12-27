# EARS real-clip evaluation

This package adds a local evaluation harness around the existing EARS prototype. It does not claim to implement an acoustic classifier or to have evaluated real recordings.

## Current contract

- Labels: speech, laughter, music, silence, noise.
- Manifest: UTF-8 JSONL with `id`, dataset-relative `path`, `label`, and optional `tags`.
- Beethoven/classical recordings sort first when tagged `beethoven_classical` or `classical`.
- Audio: uncompressed PCM WAV, mono/stereo, 8/16/24/32-bit samples.
- Predictor: injected callable receives WAV bytes and validated metadata; inference remains caller-owned.
- Metrics: accuracy, per-class recall, confusion matrix, total audio duration, mean/p50/p95 inference latency.
- Streaming: bounded rolling PCM window defaults to 2.5 seconds and accepts 2–3 seconds only.

## Run tests

```sh
python -m unittest discover -s ears/tests -v
```

## Manifest example

```json
{"id":"beethoven-01","path":"classical/beethoven-01.wav","label":"music","tags":["beethoven_classical","classical"]}
{"id":"speech-01","path":"speech/speech-01.wav","label":"speech"}
```

Keep recordings in an owner-controlled local dataset directory. Do not commit copyrighted recordings, identifiable voice recordings, or private conversations. Record consent and provenance outside the public code repository. The harness rejects paths escaping the dataset root and performs no network operations.

## Evidence status

- Prototype claim supplied by project owner: 13/13 prior tests.
- This branch: harness and synthetic unit tests added; no real-clip run is claimed.
- Real evaluation remains pending: consent-cleared clips, provenance manifest, fixed train/evaluation split, frozen model version, and independent Muse review.


## Beethoven-first real-clip intake

The 100-slot balanced evaluation template is at [`ears/datasets/beethoven_classical/manifest.template.jsonl`](datasets/beethoven_classical/manifest.template.jsonl). Its intake and recording-rights requirements are documented in [`ears/datasets/beethoven_classical/README.md`](datasets/beethoven_classical/README.md). The template contains pending local paths and is intentionally not runnable until rights-cleared recordings, provenance, and hashes are supplied. No real clips are included or claimed.
