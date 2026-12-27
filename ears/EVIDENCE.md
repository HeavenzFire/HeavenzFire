# EARS evaluation harness — evidence packet

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** lab/ears-real-clip-eval-20261216  
**Tested implementation commit:** f4a1157aaa2c3f24e8a0a0a6339a22d0bbfdee05  
**PR:** #374 (draft; open; unmerged)  
**Exact-head Actions run:** 49884275410 — success  
**Workflow:** EARS real-clip evaluation harness  
**Command:** `python -m unittest discover -s ears/tests -v`  
**Measured:** **10 tests passed, 0 failed** (Python 3.12).

## Failure and correction history

- Initial exact-head attempt: run 49883860586, **9 passed / 1 error**. A nonexistent traversal target raised `FileNotFoundError` before the path-containment assertion could report a controlled `ValueError`.
- Correction: commit `f4a1157aaa2c3f24e8a0a0a6339a22d0bbfdee05` resolves the path non-strictly, checks containment, then performs strict existence resolution and normalizes resolution failures.
- Corrected exact-head run: 49884275410, **10/10 passed**.
- Additional push-triggered run: 49884258686, success.

## What the tests prove

Synthetic tests cover WAV metadata, predictor evaluation/confusion counts, empty-manifest behavior, classical-first ordering, path containment, invalid labels, and the 2.5-second rolling buffer/frame alignment.

## What remains unmeasured

- Consent-cleared real audio clips evaluated: **0**.
- Speech/laughter/music/silence/noise recognition quality: not measured.
- Beethoven/classical recognition performance: not measured.
- End-to-end streaming latency, dropped-frame behavior and hardware load: not measured.
- The predictor is injected; this harness does not implement the acoustic model.
- Muse independent review: pending.

No copyrighted/private recordings were added to the repository. No audio egress or cloud inference is part of this harness.


## Beethoven-first manifest preparation — 2026-12-16

- Added `ears/datasets/beethoven_classical/manifest.template.jsonl` with **100 intake slots**.
- Distribution: 20 music (10 Beethoven + 10 other classical), 20 speech, 20 laughter, 20 silence, 20 noise.
- Beethoven rows are tagged `beethoven_classical` and sort first; other classical rows sort second.
- All rows are evaluation-only and carry pending local asset paths, source IDs, rights/license/attribution review, and null SHA-256 values.
- Added dataset intake README distinguishing public-domain compositions from recording/master rights.
- Added a manifest test asserting 100 rows, class balance, Beethoven-first ordering, and unmaterialized/pending rights status.
- Current manifest is a **template only**. Actual rights-cleared audio clips evaluated: **0**.
- No audio files were committed; no audio egress, cloud inference, or telemetry.
- The evaluator currently ignores provenance metadata; the README explicitly requires manual local preflight before real evaluation. Programmatic rights/hash enforcement remains a follow-up.

**New test inventory:** 11 test methods. Exact tested code head: `5b3e4733553d663f66e37d049099fcf60b0672f7`. GitHub Actions push run [49891492915](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49891492915) — success. Command: `python -m unittest discover -s ears/tests -v`. **11 passed, 0 failed**, Python 3.12.16. The manifest test confirmed 100 balanced rows, Beethoven-first ordering, and pending asset/rights metadata.

**No real-clip test was performed.** The 100 rows are intake slots only; actual rights-cleared audio clips evaluated remains 0.
## Real-clip preflight hardening — 2026-12-16

- Added `validate_real_clip_manifest(manifest_path, local_dataset_root)` to `ears/evaluation.py`.
- It rejects duplicate clip IDs; missing source/license/attribution; rights status other than `cleared`; unresolved consent for voice/environment recordings; non-evaluation split; malformed or mismatched SHA-256; non-PCM WAV; and duration mismatch beyond 50 ms.
- Added synthetic WAV tests that exercise the preflight success path and rights/hash/duration rejection. These are harness tests, not Beethoven recordings.
- Test inventory is now 12 test methods in `ears/tests/test_evaluation.py`. Current-head CI after the syntax correction is pending.
- Real recording count remains **0**. Beethoven recording rights are still per-performance/per-recording, not inherited from the public-domain composition. No accuracy, recall, confusion matrix, or model quality result is measured.
### Current preflight CI result

- Workflow run: [49910531165](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49910531165), exact tested head `e9731dc6493503a3ec014c27895b5085bdbf4aa2`.
- **12 tests passed, 0 failed** after correcting the JSONL fixture newline. The earlier failed run had a literal backslash-n in the synthetic manifest; the production preflight parser correctly rejected the malformed line.
- Real Beethoven/other-classical clip count remains zero; no model accuracy is measured.