# Beethoven-first EARS real-clip intake

## Status

This directory contains a **100-slot evaluation manifest template**, not an audio dataset. No recording is present, no recording is approved for use, and no real-clip evaluation has run.

- 20 music clips: 10 Beethoven, then 10 other classical controls.
- 20 speech clips.
- 20 laughter clips.
- 20 silence clips.
- 20 noise clips.
- All rows are evaluation-only; no training split is included.
- The harness stable-sorts Beethoven/classical ahead of the other labels.

## Critical rights distinction

Beethoven's compositions are public domain. That does **not** make a particular performance, recording, master, broadcast, or digital file public domain. Verify the rights status of every recording independently. Do not assume a stream, YouTube upload, CD rip, or online archive file is reusable.

For every populated row, replace all pending metadata with:
- A local dataset-relative WAV path.
- Recording/source identifier and attribution.
- Recording-specific license or documented permission / ownership basis.
- SHA-256 of the exact WAV bytes.
- Actual duration and WAV format details in the intake record.
- Consent status where an identifiable human voice or private environment is present.
- A short note explaining the excerpt and its ground-truth label.

Speech and laughter must be synthetic, explicitly consented, or otherwise lawfully cleared. Avoid names, personal conversations, and unnecessary identifying information. Silence and noise clips must be genuine examples of their target labels, not inferred from missing data.

## Local materialization

1. Obtain 100 locally held, rights-cleared clips. Do not commit audio to this repository.
2. Place files under a private dataset root, preserving the relative directory structure in the manifest.
3. Replace each `PENDING_LOCAL_ASSET/...` path with the actual relative path.
4. Replace `PENDING_SOURCE_ID`, pending rights/license/attribution fields, and null SHA-256 with verified values.
5. Keep one 8-second excerpt per row; create the excerpt locally and record its exact source time range in your private provenance record.
6. Ensure all 100 rows have unique IDs and unique source IDs where independent-source sampling is intended.
7. Run a local preflight: verify file existence, PCM WAV format, exact SHA-256, label, and rights/consent approval before calling the predictor.
8. Freeze manifest, model/version, preprocessing, and thresholds before evaluation. Keep the manifest hash with the result.

## Suggested controlled pilot

- 20 clips per label gives a balanced 100-clip pilot.
- Music is split into 10 Beethoven and 10 non-Beethoven classical excerpts.
- Report per-class recall and confusion matrix; do not present the pilot as broad population accuracy.
- Keep Beethoven and other classical results separately visible.
- No model tuning on this evaluation set. If the model changes, create a new model version and a new held-out set.

## Harness compatibility

The base loader reads `id`, `path`, `label`, and `tags`. Real-recording runs must call `validate_real_clip_manifest` first; that strict preflight programmatically enforces the supplied rights/consent status, source/license/attribution fields, held-out split, SHA-256, PCM WAV format, duration and unique clip IDs. It cannot independently adjudicate the legal validity of a license or permission. The `PENDING_LOCAL_ASSET` paths intentionally do not resolve, so this template cannot be mistaken for a successful real-clip run.

Run the synthetic harness from the repository root:

```sh
python -m unittest discover -s ears/tests -v
```

No audio upload, cloud inference, telemetry, or network retrieval is part of this workflow.

## Executable preflight gate

Before any real recording is passed to a predictor, call `validate_real_clip_manifest(manifest_path, local_dataset_root)`. It rejects pending rights, missing source/license/attribution, unresolved voice consent, non-evaluation rows, duplicate clip IDs, missing or mismatched SHA-256, invalid/non-PCM WAV, and duration mismatch (±50 ms). It returns the clips in Beethoven-first order only after every row passes. This gate verifies the metadata supplied by the owner; it does not independently adjudicate copyright or prove a license is valid. Keep the rights documents and raw audio local, outside Git.
