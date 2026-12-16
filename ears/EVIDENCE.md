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
