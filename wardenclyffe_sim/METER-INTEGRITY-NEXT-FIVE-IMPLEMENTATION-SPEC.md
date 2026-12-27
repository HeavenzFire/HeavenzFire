# Wardenclyffe — next five meter-integrity slices

**Status:** implementation-ready design; execution remains queued pending the recorded owner-signed approval gate.  
**Scope:** synthetic/cloud-only engineering and verification on `hardbake/local-orchestrator-dots`.  
**Production gate:** `GATE_HOLD`. No physical measurement, RF transmission, field deployment, or hardware validation is claimed.

## Verified queue position

The branch queue records **233 completed slices**. The next round is the five-slice meter integrity/provenance batch below. Each queued item explicitly requires owner-signed approval and GitHub Actions cloud-only execution. Chat direction is not a cryptographic signature; no lease, worker, or running count may be fabricated.

## Shared data contract

All five slices consume synthetic instrument records with:
- stable instrument and channel identifiers;
- raw source timestamp and timezone/clock-domain metadata;
- calibration certificate identifier, validity interval, uncertainty, and provenance;
- batch/epoch identifier and predecessor digest;
- raw observation digest and immutable source reference;
- explicit missing, stale, outlier, contradicted, and unverified states.

Raw observations and original timestamps are immutable. Derived corrections, resampling, and reconciliations must be separate records that point back to the raw source. Unknown or conflicting evidence must remain unknown or conflicted; never silently substitute a plausible value.

## Slice 1 — calibration drift uncertainty and correlation envelope

**Queue ID:** `meter-calibration-drift-uncertainty-propagation-correlation-envelope`

Implement a bounded uncertainty propagation model that:
- validates certificate issue/expiry and calibration validity at the observation time;
- represents drift as an explicit time-dependent bound or distribution with stated assumptions;
- carries channel covariance/correlation groups rather than assuming independence by default;
- rejects non-positive-semidefinite covariance matrices and malformed uncertainty ranges;
- reports nominal values separately from uncertainty bounds and records the source of each assumption.

**Acceptance:** deterministic fixtures cover in-window and out-of-window certificates, monotonic uncertainty growth, correlated channels, PSD rejection, missing calibration, and stale evidence. Every output labels synthetic inputs as synthetic.

## Slice 2 — multichannel clock-skew outlier and resampling policy

**Queue ID:** `meter-multichannel-clock-skew-outlier-resampling-policy`

Implement robust detection without rewriting source timestamps:
- compare channel clock offsets against a declared reference and uncertainty;
- identify outliers using a documented robust rule and explicit threshold;
- preserve raw timestamp, offset estimate, residual, and detection reason;
- allow resampling only into a derived view with algorithm/version, source sample IDs, and interpolation bounds;
- abstain when reference quality, sample density, or skew uncertainty is insufficient.

**Acceptance:** fixtures cover constant offset, drift, isolated outlier, correlated channel shift, missing samples, daylight/timezone metadata, and a case where resampling must abstain. Tests assert raw timestamps are unchanged.

## Slice 3 — acquisition-chain cross-batch continuity

**Queue ID:** `meter-acquisition-chain-cross-batch-continuity`

Implement batch-to-batch provenance continuity:
- bind each batch to instrument, channel, acquisition epoch, time window, and predecessor digest;
- verify sequence and digest continuity across batch boundaries and instrument handoffs;
- represent legitimate epoch reset or instrument replacement with an explicit signed transition record;
- detect missing batches, duplicated IDs, reordered batches, wrong predecessor hashes, and source identity changes;
- preserve an unresolved gap rather than synthesizing a missing predecessor.

**Acceptance:** deterministic chains pass; tampering, reordering, duplication, unexplained reset, and identity mismatch fail closed; authorized transition fixtures pass without erasing the prior chain.

## Slice 4 — ledger checkpoint retention and pruning audit

**Queue ID:** `meter-ledger-checkpoint-retention-pruning-audit`

Model retention without silently destroying evidence:
- define retention policy version, retention window, legal hold, owner authorization, and checkpoint scope;
- require an explicit authorization event before pruning eligible records;
- append a tombstone/provenance event that records what was removed, why, by whom, under which policy, and which checkpoint covers it;
- distinguish payload deletion from metadata/tombstone retention;
- report which historical proofs remain verifiable and which are intentionally unavailable after authorized deletion.

**Acceptance:** unauthorized pruning is rejected; legal hold blocks pruning; checkpoint/tombstone verification succeeds; altered policy or tombstone fails; a post-prune export states its proof limitations. Tests must not actually delete user data.

## Slice 5 — certificate status contradiction reconciliation

**Queue ID:** `meter-certificate-status-contradiction-reconciliation`

Reconcile conflicting certificate evidence using explicit authority and chronology:
- preserve every source assertion with source identity, authority class, effective time, recorded time, and provenance;
- distinguish issued, active, expired, suspended, revoked, superseded, disputed, and unknown states;
- apply only a documented source-authority policy; never rely on last-write-wins;
- keep contradictory evidence visible and mark the result unresolved when authority or effective chronology is insufficient;
- retain the reason and evidence references for every resolution.

**Acceptance:** tests cover stale-but-authoritative evidence, newer lower-authority evidence, revocation, supersession, equal-authority conflict, invalid timestamps, and missing provenance. Ambiguous cases must ABSTAIN rather than select a winner.

## Cross-slice release gate

A round is complete only when:
1. owner-signed approval is validated before dispatch;
2. each bounded job checks out the exact branch and commit and has no write permission beyond its evidence artifact;
3. synthetic tests pass with exact counts and retained logs/artifacts;
4. a hash-chained aggregate ledger verifies all slice evidence;
5. an independent verifier recomputes the evidence and checks branch, source commit, artifact digest, and policy version;
6. unresolved cases are reported as ABSTAIN, never converted into PASS;
7. no hardware/site measurement is inferred from synthetic fixtures.

## Execution boundary

- GitHub Actions cloud-only; branch-only on `hardbake/local-orchestrator-dots`.
- No local workstation probes or local execution for these five queue items.
- No main merge, rebase, force push, spending, external contact, publication, or credential access.
- No physical RF transmission or unsafe high-voltage work.
- No worker counts or leases reported as running unless authenticated leases, start events, and fresh heartbeats exist.
- Blender and Talk avatar processes remain untouched.

**Current status:** design refined; all five remain queued. No slice is marked complete by this document.
