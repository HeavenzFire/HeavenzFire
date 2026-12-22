# Worker F — EARS / Sensing Real-Clip Validation Plan and Report

**Date:** 2026-12-22  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** `lab/ears-real-clip-eval-20261216`  
**Starting HEAD verified before this report:** `01be61fa5eaeec11f8c0029e0b548bd3cd9fc83b`  
**Scope:** documentation, test planning, evidence audit. No merge, spend, contact, deletion, microphone access, or audio upload.

## Executive status

**Decision: NO-GO for real-world sensing claims; GO only for continued offline harness development.**

The existing EARS package is an evaluation harness, not evidence of a production acoustic classifier or physical microphone integration. It supports five labels (speech, laughter, music, silence, noise), PCM WAV inspection, injected prediction, basic classification metrics, inference timing, and a bounded rolling PCM buffer.

The repository's evidence packet reports 12 unit tests passing on commit `e9731dc6493503a3ec014c27895b5085bdbf4aa2` (Actions run `49910531165`). Those tests use generated synthetic WAV fixtures. The evidence packet explicitly reports zero real recordings evaluated. The current branch HEAD is `01be61fa5eaeec11f8c0029e0b548bd3cd9fc83b`; the cited 12-test run is on its parent commit, not an exact-head test of this report commit.

No real audio, physical microphone, transcription engine, spatial microphone array, or measured real-world performance is established by this audit.

## 1. Objective and scope

Validate only capabilities that are actually implemented and separately identify future capabilities.

### Current harness scope
- Acoustic scene classification: speech, laughter, music, silence, noise.
- Local PCM WAV intake and format validation.
- Injected predictor evaluation with accuracy, per-class recall, confusion matrix, duration, and mean/p50/p95 inference latency.
- Bounded rolling PCM window (default 2.5 seconds; configured range 2–3 seconds).

### Not established / separate future work
- Speech-to-text transcription or word error rate.
- Speaker identification or diarization.
- Physical direction-of-arrival / source localization.
- Microphone-array calibration, beamforming, or device-specific acoustic response.
- End-to-end live capture latency, dropped-frame rate, and hardware load.
- Any claim of human-like hearing, understanding, or reliable environmental awareness.

The goal is to establish whether the implemented sensing pipeline produces repeatable, calibrated outputs under documented conditions without collecting or transmitting unnecessary personal audio.

## 2. Real-clip set design

### 2.1 Dataset structure

Use a held-out, evaluation-only pilot of 100 clips, eight seconds each, matching the existing template:
- 20 music: 10 Beethoven performances and 10 other classical controls.
- 20 speech.
- 20 laughter.
- 20 silence.
- 20 noise.

Keep Beethoven and non-Beethoven classical results separately visible. A public-domain composition does not make a particular performance, master, broadcast, or recording public domain. Verify recording-specific rights independently.

The existing template is only 100 pending intake slots. It is not a populated dataset. Do not treat the count of template rows as a count of clips.

For a credible broader validation, expand after the pilot to multiple independent recording sessions, environments, microphones, speakers (only with consent), distances, and acoustic conditions. Avoid letting one recording session or one source dominate a class. Keep source/session groups together when splitting data so near-duplicate excerpts cannot leak between training and evaluation.

### 2.2 Sources, rights, consent, provenance

Accept only locally held recordings with documented lawful use:
- Owner-created recordings with documented ownership and participant consent.
- Recordings with a license explicitly covering the particular recording and intended evaluation use.
- Explicitly consented speech/laughter recordings.
- Public-domain compositions only where the specific recording is independently verified as reusable.

Do not assume online availability implies permission. Do not download, scrape, or contact rights holders as part of this work.

For each clip retain a private provenance record containing:
- Stable clip ID and source ID.
- Source description and attribution.
- Recording-specific license / permission basis and reviewer status.
- Consent status for identifiable voices and private environments.
- Original source time range and excerpt time range.
- SHA-256 of the exact evaluation WAV bytes.
- Capture device / microphone model where known, channel layout, sample rate, bit depth, and environment notes.
- Ground-truth label and adjudication notes.
- Dataset split and dataset version.

The current code checks that several provenance strings are populated and that rights/consent fields have accepted values. It cannot independently prove the legal validity of a license, the authenticity of consent, or the truth of a supplied source ID. A human rights review remains required.

### 2.3 Diversity and coverage

Stratify and report by:
- Quiet indoor, reverberant indoor, and outdoor environments.
- Near, medium, and far source distance.
- Low and high background noise.
- Mono and stereo capture where supported.
- Multiple supported sample rates and bit depths.
- Different devices / microphones, without mixing device changes into model comparisons.
- Single-source and overlapping-source scenes.
- Speech at varied rates, accents, and vocal ranges only where participants have explicitly consented.
- Music dynamics, instrument density, and recording quality.
- Silence with measured ambient floor versus digital zero; do not confuse missing data with silence.

Record class support and subgroup support. Do not publish subgroup metrics for groups too small to be meaningful or privacy-safe.

### 2.4 Formats and normalization

The current harness accepts uncompressed PCM WAV, mono/stereo, 8/16/24/32-bit samples. Preserve original source files privately and create deterministic evaluation WAV excerpts. Record every conversion command and tool version. Do not silently resample, normalize, denoise, trim, or remix. If preprocessing is part of the product, freeze it and hash its configuration.

The current code does not accept arbitrary compressed formats directly. Any conversion to PCM WAV must be lossless where possible and documented; lossy source material must be labeled as such.

### 2.5 Labels and ground truth

Use one primary scene label from the five current classes. Add optional secondary tags for overlapping sources, environment, distance, speech presence, clipping, and noise conditions. Define annotation rules before review:
- Speech: intelligible or unintelligible human speech; exclude singing unless explicitly defined as music.
- Laughter: human laughter as the dominant target event; annotate speech/laughter overlap separately.
- Music: instrumental or vocal music, including classical.
- Silence: no target event above the agreed acoustic floor for the full excerpt; retain measured noise-floor metadata.
- Noise: non-speech/non-music environmental or device noise.

Use two independent annotators for ambiguous real clips, with adjudication and agreement reporting. Annotators must not see model predictions. Keep detailed transcript labels only if a transcription system is actually in scope. Never invent transcript text from model output and then use it as ground truth.

## 3. Synthetic set design and limits

Use deterministic generated PCM signals for unit tests and edge-case coverage:
- Digital silence and low-level noise floors.
- White/pink noise at controlled levels.
- Tone sweeps and impulses.
- Synthetic speech-like test tones only for pipeline timing / framing, not speech recognition claims.
- Programmatically mixed signals with known class labels and signal-to-noise ratios.
- Clipped, truncated, malformed, wrong-rate, wrong-channel, and partial-frame inputs.
- Known PCM frame sequences for buffer-boundary tests.
- Fake predictor outputs for confusion-matrix and metric tests.

Every synthetic artifact must be tagged `synthetic=true`, generated from a recorded seed and generator version, and stored separately from real recordings.

**Limits:** Generated signals do not model the full variability of human voices, musical performances, microphones, rooms, reverberation, wind, clothing rustle, device processing, or real-world overlap. Synthetic pass rates validate code paths and expected behavior only. They are never evidence of acoustic accuracy, consent, rights, microphone quality, or field readiness.

The existing unit suite creates temporary WAVs in tests. The positive real-clip-preflight test uses a generated 8-second zero-valued WAV with fabricated fixture metadata; this tests the validator's acceptance path, not a real recording. It must remain classified as synthetic test data.

## 4. Test matrix and proposed thresholds

All numerical thresholds below are **proposals for owner confirmation**, not existing acceptance criteria and not measured results. Freeze thresholds, model version, preprocessing, and dataset hash before the real evaluation.

| Area | Metric / method | Proposed pilot gate (TBD confirmation) | Evidence status |
|---|---|---|---|
| Intake integrity | Unique IDs, local path containment, SHA-256, PCM format, duration, provenance review | 100% valid; any failure blocks evaluation | Partial harness checks; no real set |
| Detection / 5-way scene classification | Accuracy, per-class precision/recall/F1, confusion matrix | Macro-F1 >= 0.85; each class recall >= 0.80; no class omitted | Unmeasured on real audio |
| False positives | False event rate on silence / noise clips | <= 1 false event per 10 minutes, if event detector exists | Not implemented / unmeasured |
| Transcription | WER on consented, independently transcribed speech | WER <= 20% in declared clean condition; report noisy condition separately | Out of current harness scope |
| Localization | Angular error against calibrated known source positions | median <= 15 degrees and p95 <= 30 degrees, only for supported calibrated array | No capability or hardware evidence |
| Offline inference latency | p50/p95 per clip and real-time factor | p95 <= 500 ms per 2.5 s window on named reference hardware; confirm hardware target | Harness records injected predictor timing only |
| Streaming behavior | Frame drops, buffer overflow, stale output, recovery | zero unreported drops; bounded memory; recover after malformed chunk | Buffer unit tests only; live path unmeasured |
| Robustness | Performance by SNR, distance, reverberation, overlap, device | Report all strata; no critical stratum recall below 0.70 | No real evaluation |
| Privacy | Network egress, raw audio retention, consent revoke | Zero audio egress; no raw retention by default; revoke stops capture immediately | Code / runtime audit still required |

Do not average away critical failures. Report per-class and per-condition results with denominators and confidence intervals. A 100-clip pilot is a screening study, not a universal performance guarantee.

## 5. Branch-only execution, artifacts, reproducibility

### Preflight and execution order
1. Verify repository, current branch, and HEAD before any write. Work only on `lab/ears-real-clip-eval-20261216` or a separately authorized feature branch. Never write main.
2. Confirm exact Python version, dependency lock state, and working tree status.
3. Run the existing synthetic suite:
   `python -m unittest discover -s ears/tests -v`
4. Preserve stdout/stderr, command, exit code, runtime, OS, Python version, and exact tested commit SHA.
5. Populate the real manifest only with locally held, rights-cleared clips. Keep audio and rights documents outside Git.
6. Run strict real-clip preflight and separately record the human rights/consent review. Do not treat a passing metadata validator as legal adjudication.
7. Freeze the dataset manifest, WAV hashes, model/predictor identifier and hash, preprocessing configuration, thresholds, and runtime environment.
8. Run the predictor offline against the held-out set. Ensure the evaluation path cannot access training data or tune on evaluation outcomes.
9. Generate machine-readable JSON results, a human-readable report, confusion matrix, per-class and per-condition metrics, and per-clip latency records.
10. Have an independent reviewer reproduce the run from the frozen manifest/configuration without access to model predictions during annotation.
11. Commit only code, tests, manifests with non-sensitive metadata, and reports. Never commit audio, identifiable transcripts, consent forms, or private provenance documents.

### Required artifacts
- `ears/validation/real_manifest.jsonl`: metadata only; no audio bytes or sensitive details.
- Private provenance and rights ledger stored outside the repository.
- `ears/validation/synthetic_manifest.jsonl` with explicit synthetic tags and generator seed/version.
- Frozen model and preprocessing identifiers / hashes.
- `ears/validation/results.json`: machine-readable aggregate and per-clip results, with privacy-safe IDs.
- `ears/validation/REPORT.md`: real-vs-synthetic result separation, limitations, failures, and decision.
- Test logs and CI run URL tied to exact commit.
- Independent reproduction record and reviewer identity/role, without exposing personal data.

### Reproducibility record
Every run must include repository, branch, HEAD SHA, dirty/clean state, OS, CPU/GPU and microphone model where relevant, Python/runtime version, dependency versions, model hash, dataset manifest hash, per-file hashes, preprocessing configuration hash, random seeds, thresholds, exact commands, timestamps, and exit codes.

A report without exact commit and dataset/model hashes is not reproducible.

## 6. Risks, privacy, and failure modes

- **Consent failure:** Identifiable speech or private environmental audio without valid consent must be excluded. Provide clear microphone state indication and immediate revocation.
- **Retention / egress:** Default to local-only processing, no raw audio retention, no telemetry, and no network egress. Verify with independent network and filesystem observation; do not merely infer privacy from documentation.
- **Rights confusion:** Public-domain composition is not equivalent to public-domain recording. Track rights per recording.
- **Dataset leakage:** Similar excerpts, speakers, or recording sessions across train/test can inflate scores. Group splits by source/session and hash near-duplicates.
- **Class imbalance:** Report supports and macro metrics; never hide poor minority-class performance behind aggregate accuracy.
- **Label ambiguity:** Silence versus low-level noise, speech versus singing, and laughter versus speech overlap require written annotation rules and adjudication.
- **Synthetic overclaim:** A synthetic fixture passing strict preflight does not become a real clip. Label the fixture and result as synthetic at every reporting layer.
- **Validator bypass:** Current `evaluate_manifest` accepts an injected predictor and a manifest; the strict real-clip preflight is a separate function that callers must invoke. The evaluation API does not itself prove preflight occurred. Add a single guarded real-evaluation entry point before any real run.
- **Metadata trust:** The preflight validates supplied provenance fields and file hashes but cannot prove permission, consent authenticity, or source attribution. Human review is required.
- **Capability overclaim:** No transcription or localization metric should be reported until an actual subsystem and ground-truth collection method exist.
- **Hardware mismatch:** Offline injected-predictor timing is not microphone-to-output latency. Measure end-to-end on named hardware.
- **Unsafe actuation:** Sensing must not autonomously trigger external actions. Keep capture consent-gated, visible, revocable, and fail-closed on permission loss.

## 7. Concise report template and go/no-go criteria

### Run metadata
- Repository / branch / HEAD:
- CI run and exact tested SHA:
- OS / hardware / microphone:
- Runtime and dependency versions:
- Model / predictor hash:
- Dataset manifest hash:
- Preprocessing config hash:
- Threshold version:
- Independent reviewer:

### Results — keep the evidence classes separate

| Evidence class | Count | Detection metrics | Transcription | Localization | Latency | Status |
|---|---:|---|---|---|---|---|
| Synthetic fixtures | [N] | [metrics] | N/A unless separately simulated | N/A unless separately simulated | [measured harness timing] | Synthetic only |
| Real recorded clips | [N] | [metrics + denominators] | [WER or not in scope] | [angular error or not in scope] | [end-to-end measurements] | UNVALIDATED until actual run |
| Live microphone | [N sessions] | [metrics] | [WER or not in scope] | [error or not in scope] | [capture-to-output] | UNVALIDATED until device test |

### Findings
- Passed:
- Failed:
- Blocked:
- Unvalidated:
- Dataset exclusions:
- Privacy / egress observations:
- Reproduction result:
- Residual risks:

### Decision rules
**GO for a narrowly stated capability** only when:
1. Rights and consent review is complete for every real clip.
2. Dataset, model, preprocessing, and thresholds are frozen and hashed.
3. All required real-clip thresholds are met with denominators and per-class/per-condition reporting.
4. No critical privacy, egress, retention, consent-revocation, or data-integrity issue remains.
5. An independent reviewer reproduces the result on the exact commit.
6. Hardware claims are supported by real device measurements, not synthetic fixtures.

**NO-GO** if any critical rights/consent issue exists, real clips are absent, required thresholds fail, the evaluation set leaks into tuning, the run cannot be reproduced, privacy controls fail, or the claimed capability is not implemented.

**Current decision:** NO-GO for claims of real-world ears/sensing accuracy, transcription, localization, or live microphone readiness. GO for continued branch-only work on the offline evaluation harness and intake safeguards. Real recorded clip evidence remains **UNVALIDATED (0 clips reported evaluated)**.
