# Unified Field Integration Layer — W2-4

**Status:** IMPLEMENTED IN BRANCH; runtime integration and independent verification pending.  
**Branch:** `feat/w2-4-unified-field-integration-20261214`  
**Contract:** `heavenzfire.unified-field.state.v1` snapshots + `heavenzfire.event.v1` events.

## 1. Purpose and non-claims

This layer defines the shared state envelope, cross-subsystem event semantics, deterministic policy resolution, and measurable software coordination metrics. It is an integration contract, not a new physical field theory. "Resonance", "coherence", "fractal", "quantum", and "frequency" must not be presented as physical measurements unless a separately specified instrument, calibration, unit system, and empirical validation exist.

The layer is deliberately an adapter boundary. It does not silently replace subsystem storage, clinical models, security gates, OASIS indexing, or worker runtimes. No clinical decision, individual dosing, physical actuation, shell execution, external network action, autonomous merge, or permission escalation is authorized.

## 2. Shared state model

Canonical schemas: [state snapshot](../../contracts/unified-field-state-v1.schema.json) and [event envelope](../../contracts/event-v1.schema.json).

| Field | Meaning | Authority |
|---|---|---|
| `fieldId`, `epoch`, `revision` | Aggregate identity, generation, monotonic committed revision | Field coordinator |
| `authority` | Coordinator identity and policy version; approval reference when applicable | Signed governance/approval service |
| `nodes[]` | Subsystem or worker view with scope, status, capabilities, state digest, evidence/memory references and permissions | Owning subsystem adapter |
| `edges[]` | Explicit event, dependency, evidence, delegation, or observation relationship | Integration registry |
| `policy` | Fail-closed decision order and hard safety flags | Gatekeeper policy |
| `metrics` | Derived values, never source-of-truth state | Deterministic metric reducer |
| `integrity` | Event schema, ledger head, state digest and optional signature reference | Ledger/verifier |

### Fractal hierarchy and memory

The supported scopes are `quantum → nano → micro → cell → macro`. A node at any scope uses the same envelope, event grammar, capability vocabulary, policy lattice, evidence-reference rules, and reducer. Parent-child relationships are explicit through `parentNodeId`; scope labels do not confer authority.

A child inherits a **capability contract**, not a copy of a parent's secrets or unrestricted memory. Persistent memories are referenced by opaque `memoryRefs` and resolved only through the owning store's access-control checks. Each reference must carry provenance, retention class, and reader permissions in the memory service. No automatic cross-scope replication is implied. Worker spawning is a proposal until a scheduler creates a bounded, authenticated worker identity and records its lineage.

## 3. Event contract and propagation

Every event uses `heavenzfire.event.v1` and contains: `eventId`, `aggregateId`, `eventType`, `producerId`, `occurredAt`, `sequence`, `expectedRevision`, `idempotencyKey`, and object `payload`. The ledger adapter adds its own sequence/hash-chain metadata; do not overwrite ledger-reserved fields.

Rules:

1. **Validate before append:** schema, producer authorization, payload bounds, timestamp, aggregate, and capability are checked before durable write.
2. **Append before publish:** persist the event and outbox record atomically. If the existing JSONL ledger cannot transact with an outbox, use a recoverable outbox journal keyed by event ID; never publish first and hope persistence succeeds.
3. **At-least-once delivery:** consumers deduplicate by `idempotencyKey` and retain processed-event receipts. Exactly-once delivery is not claimed.
4. **Causal order:** enforce monotonic sequence and `expectedRevision` per aggregate. Gaps are buffered only within a configured bounded window; otherwise quarantine and request a verified snapshot.
5. **No arbitrary replay cursor:** replay begins at genesis or from a verified snapshot bound to state digest and ledger head. An unanchored partial replay is rejected.
6. **Bounded fan-out:** route only over registered enabled edges to authorized consumers. Apply per-consumer queue, payload, retry, and dead-letter limits. No implicit broadcast to every worker.
7. **No event-as-command confusion:** event payloads are data, never executable code. A proposal event is not an execution authorization.
8. **Privacy:** do not put PHI, credentials, private file paths, or raw OASIS media in events. Carry opaque evidence/content references plus hashes.
9. **Failure behavior:** invalid, unauthorized, stale, or unverifiable events are quarantined with a stable reason code; they do not partially mutate the materialized state.

## 4. Conflict resolution and authority

The authoritative revision is changed only by a coordinator applying a validated event against the exact expected revision. Competing worker updates are proposals, not last-write-wins state mutations.

- Revision mismatch → `REVISION_CONFLICT`; re-read current snapshot, rebase proposal, and obtain a new approval if its meaning or digest changed.
- Same idempotency key + same canonical event digest → idempotent no-op.
- Same idempotency key + different digest → `IDEMPOTENCY_KEY_CONFLICT`, quarantine.
- Sequence gap or ledger-head mismatch → `ABSTAIN`, stop dependent propagation pending verified recovery.
- Policy decisions use the strict lattice `DENY > ABSTAIN > ALLOW`. DENY from any mandatory gate blocks. Missing, stale, malformed, or unavailable mandatory gate output is ABSTAIN. ALLOW requires every mandatory gate to explicitly ALLOW.
- Security and privacy restrictions are non-overridable by worker priority, consensus score, resonance, or majority vote.
- Conflicting evidence is preserved as separate provenance-bearing claims; do not average categorical facts or silently select the newest source.
- Human approval binds to the exact candidate digest, action, scope, expiry, and one-time nonce. Any changed candidate invalidates prior approval.
- No automated merge to `main`; Zach's explicit approval remains an external release gate.

The policy order is a deterministic software rule, not a claim that all ethical or scientific conflicts can be reduced to three values.

## 5. Metrics — exact definitions

All values are computed over an explicitly supplied expected-node set and one immutable snapshot revision. Report numerators, denominators, sample time, and snapshot digest alongside values.

### Availability

`availability = reportingExpectedNodes / expectedNodes`

A node is reporting when it has a valid current status in the snapshot: ACTIVE, DEGRADED, BLOCKED, or REVIEW_REQUIRED. OFFLINE, absent, invalid, or stale nodes do not count. Empty expected set returns 0 and is flagged as an invalid measurement population.

### State coherence

`coherence = max(count(ACTIVE nodes sharing an identical stateDigest)) / activeReportingNodes`

This measures exact state-digest agreement among ACTIVE nodes only. DEGRADED/BLOCKED/REVIEW_REQUIRED nodes contribute to availability but not the coherence denominator. If there are no ACTIVE nodes, coherence is 0. It is not semantic agreement, correctness, safety, or consensus quality.

### Software phase resonance

For ACTIVE nodes with finite `phaseRadians ∈ [0, 2π)` and positive `phaseWeight`:

`R = sqrt((Σ wᵢ cos θᵢ)² + (Σ wᵢ sin θᵢ)²) / Σ wᵢ`

Clamp numerical roundoff to [0,1]. Return null when there are no eligible phase samples. Report sample count and weight sum. This is a circular-statistics measure over software-declared phase values; absent a calibrated physical sensor it is **not** physical frequency, electromagnetic resonance, quantum coherence, or evidence of synchronization in hardware.

### Additional operational metrics (required in production dashboards)

- Event delivery latency: consumer durable-ack timestamp minus producer durable-append timestamp; report p50/p95/p99 and sample count.
- Duplicate rate: duplicate deliveries / total deliveries in the window.
- Quarantine rate: quarantined events / validated event attempts.
- Revision-conflict rate: revision conflicts / accepted proposal attempts.
- Replay integrity: boolean verification of event chain + snapshot digest + sequence continuity; never a percentage.
- PBPK numerical residual: model-specific residual with equation, units, solver, tolerance and reference solution; never substitute field coherence/resonance.

No composite "Unified Field score" is defined. Combining these measures into one score would conceal different failure modes.

## 6. Integration map per subsystem

| Subsystem | Publishes into field | Consumes from field | Adapter boundary / hard rule |
|---|---|---|---|
| Sophia extension | capability manifest, UI/audio/perception state digest, consent and feature readiness | authorized capability view, policy result, evidence refs | WebAudio and extension state remain owned by Sophia; audio samples/transcripts are not copied into the field by default |
| Gatekeeper v1.3.0 | policy version, gate verdict, reason codes, authorization references | event proposals, exact candidate digest, scope and permission context | Gatekeeper is authoritative for policy decisions; field metrics cannot override DENY/ABSTAIN |
| `heavenzfire.event.v1` ledger | append receipts, sequence, chain head, event provenance | validated append requests and snapshot checkpoints | ledger remains source of event history; hash chain is tamper-evident, not tamper-proof; single-writer unless locking/transaction support is verified |
| PBPK disease layers | model/version, parameter-set hash, units, assumptions, uncertainty, run status, residuals and provenance | approved de-identified inputs, policy state, compute budget | research-only; no PHI in public repo/events; no diagnosis, treatment, or individual dosing; no Sophia clinical rendering without independent validation status |
| OASIS | index/cache health, content identity, source hash, scan generation, integrity result | opaque content IDs and authorized local retrieval requests | source files remain untouched; do not publish local paths, thumbnails, or image bytes; OASIS is local-first and has no telemetry/network client in current documented implementation |
| Swarm workers | authenticated worker identity, scope/parent, declared capabilities, lease, task result digest, evidence refs | bounded task envelopes, capability contracts, policy verdicts, cancellation and lease expiry | role count ≠ process count ≠ independent reasoning; no worker may approve its own work or directly mutate authoritative state |

### Proposed graph

`Gatekeeper → validated event → ledger/outbox → integration reducer → versioned snapshot → authorized subsystem projections`

Sophia, PBPK, OASIS, and swarm adapters publish domain events through the same contract. Workers receive scoped projections, not unrestricted global state. The graph is logical and does not claim live connections until each adapter passes end-to-end tests.

## 7. Falsifiable simulation harness

Implementation: `unified-field-core.cjs`; tests: `unified-field-core.test.cjs`.

Run:

```sh
node --check UnifiedField/Integration/unified-field-core.cjs
node --test UnifiedField/Integration/unified-field-core.test.cjs
```

The harness tests deterministic canonical hashing, fail-closed decision order, metric denominators, event sequence, expected revision, idempotency, unknown event rejection, and invalid references. It is a pure software reducer using synthetic fixtures. It does not simulate physical oscillators, medical outcomes, real distributed delivery, cryptographic signer identity, or actual multi-process concurrency.

### Falsifiable acceptance checks

| ID | Hypothesis | Falsifier / expected rejection |
|---|---|---|
| UF-01 | Same logical JSON state hashes identically regardless of key insertion order | Different digest for reordered object keys |
| UF-02 | DENY dominates every combination; ABSTAIN dominates ALLOW | Any mixed input returns ALLOW when a required gate is not ALLOW |
| UF-03 | A valid event advances exactly one revision | Revision unchanged or advances by more than one |
| UF-04 | Re-delivery with same idempotency key and bytes has no second effect | Revision changes on duplicate |
| UF-05 | Reuse of idempotency key with changed bytes is rejected | Mutated payload is accepted |
| UF-06 | Stale expected revision and sequence gap cannot mutate state | State changes after either rejection |
| UF-07 | Availability/coherence/resonance match the formulas above | Fixture values differ from independently hand-calculated values |
| UF-08 | Unknown event types cannot execute as commands | Unknown event is applied or invokes side effects |
| UF-09 | PHI and raw media are absent from integration fixtures/artifacts | Secret/PHI scan finds sensitive values in committed fixtures |
| UF-10 | PBPK output cannot be elevated to clinical status by integration metadata | Any path sets clinicalUseAllowed=true or treats software tests as clinical validation |

A passing unit suite establishes only the tested code properties. Production acceptance additionally requires schema-validator tests, exact ledger adapter tests, crash/restart/outbox recovery, multi-process race tests against the chosen storage engine, authorization and signature verification, payload/queue limits, privacy review, and end-to-end tests for every adapter.

## 8. Evidence naming and status

Use immutable evidence names under `evidence/unified-field/w2-4/`:

- `W2-4-ARCH-001-state-contract.md`
- `W2-4-SCHEMA-001-state-v1.schema.json`
- `W2-4-TEST-001-unit-results.txt`
- `W2-4-TEST-002-falsification-matrix.json`
- `W2-4-INT-001-adapter-matrix.md`
- `W2-4-SEC-001-threat-review.md`
- `W2-4-MUSE-001-independent-verification.md`
- `W2-4-ZACH-001-approval-record.md`

Each evidence record must include branch, commit SHA, exact command, runtime/tool versions, UTC timestamp, exit status, artifact SHA-256, reviewer identity, and scope/limitations. Never label an unexecuted test PASS. Status vocabulary follows `UnifiedField/RESEARCH-ENGAGEMENT-CHARTER.md`. At head `306fda711e94cfbb08402da2177ef6d069de5a75`, the dedicated Node 20 workflow executed the exact syntax and unit commands successfully: 13 tests passed, 0 failed. This supports UNIT_TESTED for that code revision only; adapter integration and independent verification remain pending.

## 9. Independent technical verification checklist

- [ ] Checkout exact branch and record HEAD SHA; confirm base is `main` and no merge occurred.
- [ ] Validate JSON Schema with an independent draft-2020-12 validator; test unknown fields, missing required fields, invalid enums, bad hashes, invalid phase range and duplicate IDs.
- [ ] Run Node syntax check and exact unit suite; retain raw stdout/stderr and exit code.
- [ ] Reimplement availability, coherence and circular resonance calculations independently; compare fixtures including empty sets, one sample, opposite phases, unequal weights, stale/offline nodes and duplicate state digests.
- [ ] Verify decision lattice permutations and prove missing/invalid mandatory gate output cannot ALLOW.
- [ ] Verify event schema compatibility with actual ledger adapter; reserved ledger fields cannot be overwritten.
- [ ] Test append-before-publish recovery, duplicate delivery, consumer crash, outbox replay, sequence gaps, snapshot-anchored replay and hash-head mismatch.
- [ ] Race two writers at the same expected revision; exactly one authoritative transition may commit.
- [ ] Test worker scope/capability isolation, memory-reference ACL enforcement, lease expiry, cancellation and no self-approval.
- [ ] Verify OASIS adapter exports opaque IDs/hashes only and does not expose absolute paths or raw media.
- [ ] Verify PBPK provenance, units, uncertainty and research-only flag; ensure no PHI enters Git or CI.
- [ ] Verify Sophia adapter consent/audio-data minimization and Gatekeeper verdict binding to exact candidate digest.
- [ ] Inspect privacy/security: no telemetry, no unapproved egress, no secrets/PHI, no executable event payloads.
- [ ] Record each failure as a separate immutable evidence artifact; do not edit prior failed evidence.
- [ ] Provide independent verdict: PASS / FAIL / BLOCKED per criterion, with evidence references and residual risks.

## 10. Delivery gate

This branch is a proposed integration layer, not a completed live integration. The schema, reducer, deterministic test suite and adapter map are authored here. The dedicated unit suite passed 13/13 at code revision `306fda711e94cfbb08402da2177ef6d069de5a75`. Production adapter wiring, independent technical verification, and Zach approval remain outstanding. The legacy Muse persona and Zachary digital mirror are not mandatory technical signers. A documentation-only follow-up may trigger a fresh CI run; do not merge to `main` or mark the overall Unified Field integration release-ready before the remaining gates pass.
