# Hive and Orchestrator Architecture v1

**Status:** Architecture decision and integration contract; not a claim that every target component is implemented.
**Repository:** `HeavenzFire/HeavenzFire`
**Branch scope:** `fix/hive-orchestrator-ready`
**Last inspected head before this document:** `d505bb51153afd136c59e1825887f7c305647e3d`

## 1. Decision

Keep the Hive, local orchestrator, worker lease registry, remote runner, and dashboard as separate components with explicit contracts. Do not collapse them into one process or treat a registered worker slot as a running worker.

The architecture has five planes:

1. **Control plane:** task proposals, approvals, policy evaluation, dependency DAG, cancellation, deadlines, and idempotency.
2. **Scheduling plane:** deterministic role ordering, backend capacity admission, queueing, and bounded dispatch.
3. **Execution plane:** local inference adapters and separately authorized remote PeerLink/GitHub runner adapters.
4. **Evidence plane:** append-only task/run events, immutable input/output digests, lease history, and independent verification records.
5. **Presentation plane:** read-only projections of current state and history. Dashboards never become an authorization or source-of-truth service.

## 2. Observed component boundaries

The following are repository observations from the inspected branch, not inferred deployment claims:

| Component | Observed responsibility | Boundary |
|---|---|---|
| `UnifiedField/FieldCore/agent-role-registry.cjs` | Canonical immutable 16-role DAG and dependency validator | Sole source of role identity, metadata, and dependency edges; consumers import this object |
| `UnifiedField/AgentHive/hive.cjs` | Plans backend assignments, applies autonomy admission, queues ready roles, and dispatches bounded calls | Maximum parallelism is 16; default configured parallelism is 4 |
| `UnifiedField/LocalOrchestrator/orchestrator.cjs` | Local task proposal/approval/run/verify HTTP lifecycle and provider selection | Loopback-only control server; local JSONL task ledger |
| `UnifiedField/LocalOrchestrator/worker-lease-registry.cjs` | Durable worker leases, heartbeats, event journal, lock and recovery behavior | Single-host shared-filesystem coordination, not a distributed database |
| `UnifiedField/AgentHive/cloud-hive-runner.cjs` | PeerLink health/capacity discovery and remote Hive adapter | Current admission configuration deliberately abstains; no remote dispatch should be represented as enabled |
| `UnifiedField/FieldCore/shared-task-contract.cjs` | Shared task schema and explicit state-transition validation | Contract utility; not by itself a durable coordinator or approval authority |
| GitHub Actions validation workflows | Parallel repository validation and bounded branch CI | CI jobs are not autonomous model workers |
| Dashboard | Human-readable status projection | Must display observed leases/heartbeats and provenance, not infer runtime state from registry size |

The FieldCore role registry is now the canonical source. `QuantumLab/sixteen-role-orchestrator.cjs` and `AgentHive/hive.cjs` import the same exported `ROLES` object; the QuantumLab and Hive test suites also consume that module. `agent-role-registry.test.cjs` verifies uniqueness, immutability, dependency resolution, and cycle rejection. `AgentHive/cross-component-contract.test.cjs` checks object identity and the task/lease contract surface. Keep all future role changes in FieldCore only.

## 3. Canonical task envelope

Every scheduler or transport adapter should carry one versioned task envelope. Fields are immutable after admission except for explicitly append-only status/evidence events.

Required logical fields:

- `schema`: protocol identifier and version.
- `taskId`, `runId`, `roleId`, `workerId`: stable, validated identifiers.
- `parentTaskId` and `dependsOn`: explicit DAG lineage.
- `inputSha256`, `dependencyResultSha256[]`, and optional `outputSha256`.
- `repository`, `branch`, and full `candidateCommit` when a task concerns code.
- `policyVersion`, `approvalRef`, and `capabilitySet`.
- `attempt`, `maxAttempts`, `deadline`, and `idempotencyKey`.
- `backendId`, `modelId`, and pinned execution settings where available.
- `createdAt`, logical sequence/tick, and explicit event provenance.

The idempotency key must be derived from a canonical serialization of the immutable task identity and input digest. A retry is a new attempt for the same task, not a new task with silently changed inputs. Any changed input or policy requires a new task identity or an explicitly versioned superseding record.

## 4. Lifecycle and invariants

Use the existing proposal/approval/execution separation. The orchestration lifecycle must not infer approval from a caller-supplied boolean, workflow label, environment variable, or model output.

| State | Meaning | Permitted next states |
|---|---|---|
| `proposed` | Immutable request captured; no execution authority | `approved`, `rejected`, `review_required` |
| `approved` | Trusted approval evidence verified for this exact task and input digest | `running`, `rejected`, `review_required` |
| `running` | A valid worker lease is held and heartbeat is fresh | `completed`, `failed`, `review_required` |
| `completed` | Execution returned an output; semantic correctness is not implied | Terminal execution state; verification is separate |
| `failed` | Execution attempt failed or was interrupted | Retry only through an explicit bounded retry transition/new attempt |
| `review_required` | Output or evidence awaits independent review | `approved` or `rejected` after review |
| `rejected` | Explicitly denied or invalidated | Terminal |

Hard invariants:

- A worker is `running` only while its lease is valid and its heartbeat is within the configured freshness window.
- Lease expiry means `stale`; it does not mean completed, failed, or automatically safe to retry.
- Every claim/renew/release/expire transition is appended to the evidence journal.
- A lease carries a monotonically increasing fencing generation. A stale worker cannot commit a result after a newer generation has claimed the task.
- Cancellation is cooperative and recorded. A cancelled or interrupted task cannot be marked completed merely because a provider returned late.
- Retries are bounded, jitter/backoff policy is explicit, and only retryable failure classes are retried.
- Dependency failure blocks downstream work; it never fabricates a successful prerequisite.
- Analysis completion, source verification, merge authorization, and deployment authorization are separate decisions.

## 5. Scheduling and capacity

The scheduler is deterministic with respect to captured inputs and policy: stable role order, explicit priority, logical enqueue order, deterministic tie-breaking, and reproducible traces. Cryptographic tokens, signatures, nonces, and lease capabilities remain cryptographically random; never derive them from the scheduler PRNG.

Capacity admission is hierarchical:

1. Global run ceiling.
2. Backend/provider concurrency and quota ceiling.
3. Worker capability and role compatibility.
4. Per-worker concurrency.
5. Per-task deadline and retry budget.

Missing capacity telemetry must fail closed or queue work; it must not be interpreted as unlimited capacity. Apply backpressure before dispatch. A logical slot, registered worker, CI matrix entry, or planned capacity figure is not a live process.

The documented 1,000-slot target is staged capacity, not a launch instruction. Preserve the measured gates: 16-role lifecycle correctness; 72-shard CI measurement; 250-slot bounded sharding; then 1,000 only after durable shared coordination, quota/cost approval, fencing, and recovery evidence. No scale step should increase concurrency or spending by implication.

## 6. Local and remote execution

**Local path:** Keep the orchestrator control server bound to loopback. Local Ollama/llama.cpp adapters remain loopback-only. Protect task journals and lease files with operating-system permissions. Recover interrupted work as an explicit failed/interrupted state; never silently replay a running task.

**Remote path:** Remote execution requires a distinct authenticated transport, per-worker identity, task-bound approval, isolation attestation, quota enforcement, and a durable shared coordinator. The current filesystem lease registry is single-host only. Do not expose its HTTP or filesystem coordination interface directly to the public internet or treat a shared folder as a distributed database.

The inspected cloud Hive adapter is intentionally ABSTAIN-only because it lacks a cryptographically verified admission provider. Preserve that fail-closed behavior until signed approval, evidence, budget, and isolation verification are implemented and independently tested. Workflow metadata is traceability, not trusted approval evidence.

## 7. Evidence, privacy, and dashboard

- Keep the event journal append-only and hash-linked; retain schema version, sequence, prior hash, event digest, and observed time.
- Store event history separately from the current-state projection. The projection can be rebuilt and must never be the only evidence.
- Bind verification to the exact candidate commit and tested commit. Revision drift means abstain.
- Treat model output and worker-produced artifacts as untrusted until independently verified.
- Redact credentials and private payloads before logs or artifacts. Never put secrets, personal records, or private task contents in public Git or CI artifacts.
- Default to zero telemetry. Operational diagnostics stay local/self-hosted unless an owner explicitly enables a specific, documented channel.
- Dashboard fields must distinguish `registered`, `idle`, `queued`, `leased`, `running`, `stale`, `completed`, `failed`, `blocked`, and `review_required`. Display source, timestamp, freshness, branch/commit, and confidence/provenance for every aggregate.
- A missing or stale heartbeat is `unknown/stale`, never `online`.

## 8. API and compatibility rules

- Version task, event, lease, and dashboard contracts independently.
- Reject unknown required schema versions and malformed identifiers at ingress.
- Add fields compatibly; do not silently reinterpret existing fields.
- Keep adapters thin: transport-specific code maps to the canonical envelope and does not own policy, task state, or evidence semantics.
- Use explicit timeouts, bounded request bodies, redirect policy, and structured error codes.
- Never leak lease tokens, approval evidence, provider credentials, or private task data through status endpoints.
- Health endpoints report process health only. Capability discovery and authorization are separate endpoints/contracts.

## 9. Production-readiness gates

The architecture is not enterprise-production-ready until evidence closes each applicable gate:

1. **Registry ownership:** one canonical role registry; all consumers import it; generated/documented DAG matches runtime.
2. **Contract conformance:** schema validation and compatibility tests across Hive, local orchestrator, lease registry, PeerLink adapter, CI, and dashboard.
3. **Concurrency correctness:** competing claims, duplicate submissions, lease renewal races, expiry, fencing, and stale-result rejection tested under process contention.
4. **Recovery:** crash at every lifecycle boundary, torn journal tail, malformed complete record, lock-owner death, interrupted provider call, and replay behavior tested.
5. **Security:** negative tests for unauthorized approval, wrong task/input digest, token leakage, unsafe redirects, non-loopback binds, privilege escalation, and public artifact leakage.
6. **Remote coordination:** authenticated multi-host coordinator with atomic claims and fencing; single-host file locks do not satisfy this gate.
7. **Operations:** measured queue delay, dispatch latency, throughput, failure rate, stale lease rate, provider quota, and resource ceilings under reproducible load.
8. **Independent verification:** CI evidence tied to the full branch commit, plus a separate verifier reproducing critical claims. A passing test suite does not certify semantic correctness or deployment.
9. **Rollback:** versioned migration, backward compatibility window, backup/restore rehearsal, and owner-controlled rollback.
10. **Privacy:** documented data inventory, retention, redaction, and proof that default execution has no unapproved telemetry.

## 10. Immediate architecture work order

1. Resolve role-registry ownership drift without introducing a second source of truth.
2. Define one canonical task/event envelope and generate validators for each adapter.
3. Add fencing generations to lease claim/renew/result-commit paths before multi-host execution.
4. Add cross-component contract tests using fake providers and deterministic clocks.
5. Add a dashboard projection test proving stale/unknown is never rendered as active.
6. Keep remote execution blocked until its admission verifier and shared coordinator pass the production gates.

This document defines the integration target and identifies explicit gaps. It does not claim that the gaps are already closed, that 1,000 workers are running, or that remote execution is deployed.


## 11. Canonical registry and contract-test evidence (2026-12-28)

The canonical registry and its first cross-component checks were added on `fix/hive-orchestrator-ready`.

- Canonical registry: `UnifiedField/FieldCore/agent-role-registry.cjs`; frozen role records and dependency arrays; validates exactly 16 unique roles, known dependencies, no self-edges, and acyclic dependency graph.
- Consumer wiring: QuantumLab and AgentHive import the exact same registry module. AgentHive exports the same reference for identity assertions; its existing test now imports from FieldCore.
- Focused tests: `UnifiedField/FieldCore/agent-role-registry.test.cjs` and `UnifiedField/AgentHive/cross-component-contract.test.cjs`.
- Cross-component assertions cover shared role-object identity, DAG dependency resolution, task proposal/approval/running transitions, local lease-registry API availability and empty-journal verification, and fail-closed Hive construction without a trusted admission provider.

**Evidence status:** source edits are committed and individually read back from the target branch. These tests have not yet been executed in a checkout and no green CI run for the resulting head has yet been observed. Do not treat the existence of test files as passing test evidence.


## 12. Architecture gate evidence matrix

| Gate | Evidence now present on branch | Status |
|---|---|---|
| Single canonical 16-role source | FieldCore registry; QuantumLab and Hive import it; Hive validates injected role graphs | Implemented in source; runtime tests pending |
| Registry integrity | Unit tests cover uniqueness, immutability, missing edges, duplicate IDs, and cycles | Tests added; execution pending |
| Cross-component contract | Tests assert shared object identity, task state transitions, lease API surface, empty journal verification, and fail-closed admission construction | Tests added; execution pending |
| CI enforcement | Cloud Hive workflow includes canonical registry, cross-component, QuantumLab, shared-task, Hive, and LocalOrchestrator worker-lease tests; lease source syntax check added | Workflow updated; run evidence pending |
| Lease fencing / multi-host claims | Local registry serializes same-filesystem processes with an exclusive-create lock; each claim advances a per-task fencing generation; 22 lease tests now cover competing claims and stale-owner cases | Single-host multi-process source/tests present; execution pending. Multi-host coordination remains open |
| Remote signed admission and isolation | Cloud adapter remains ABSTAIN-only without cryptographically verified admission | Open; remote dispatch remains blocked |
| Crash/race/recovery qualification | Tests cover worker process exit, lease expiry/reclaim, generation advance, stale completion rejection, registry restart, dead lock-owner reclamation, 8-process claim contention, and incomplete-tail preservation | Expanded test matrix added; CI execution pending. Torn journals fail closed and require reviewed operator recovery |
| Windows/macOS/Ubuntu parity | No new cross-OS evidence was produced by this change set | Open |
| Load/capacity qualification | No new 16/72/250/1,000-slot benchmark evidence was produced | Open |
| Independent verification | Source readback and commit identity checked; test execution and independent semantic review not yet recorded | Partial |

**Current gate decision:** architecture source ownership is corrected, but the orchestration system is **not certified enterprise-production-ready**. The unclosed multi-host coordination, remote admission, recovery, cross-OS, load, and independent-verification gates remain release blockers. A successful unit workflow will close only the test-execution portion of the first four rows; it will not close the remaining production gates.

## 13. Lease contention, fencing, and recovery refinement (2026-12-28)

The LocalOrchestrator lease registry is a **single-host, shared-filesystem coordinator**. Its lock protocol uses exclusive file creation (wx), a random lock-owner token, bounded wait, and stale-lock reclamation only when the recorded PID is no longer alive and the lock age exceeds the configured threshold. Each claim is serialized under that lock and appended to the hash-linked event journal with a strictly increasing per-task `fenceGeneration`. Heartbeat, completion, and failure calls require the current worker identity, lease capability token, and exact generation; expired or superseded claims are rejected before a completion event can be appended.

The lease-registry suite now contains 23 test cases. In addition to the existing two-process contention, crash/expiry/reclaim, generation-advance, stale heartbeat/completion/failure, journal-integrity, and restart tests, it adds:
- Eight independent Node processes racing to claim one task; exactly one claim may win and the journal must still verify.
- Reclamation of a stale lock only after the recorded owner process has exited.
- An incomplete coordinator journal tail blocks new claims, remains byte-for-byte unchanged, and is reported by verification rather than silently truncated.
- Blank lines and noncanonical JSON encodings are rejected without rewriting the journal, preventing semantically invisible byte-level edits from passing verification.

The Cloud Agent Hive workflow now syntax-checks the lease registry and executes `UnifiedField/LocalOrchestrator/worker-lease-registry.test.cjs`. The test source and workflow changes are committed, but no passing run is claimed until GitHub Actions reports the exact head and successful job/step results.

**Fencing boundary limitation:** the registry rejects stale workers when they try to renew or commit through this registry. That does not, by itself, fence an already-running stale process from writing to an unrelated database, object store, filesystem, or external API. Every protected sink must atomically persist and compare the highest accepted generation for its resource scope (or use an equivalent conditional-write/idempotency protocol). No general sink-side fencing adapter is established by this change. Do not describe external side effects as fenced until each sink has its own enforcement and race tests.

**Crash-recovery boundary limitation:** worker-process death is recovered by lease expiry and a new generation. A clean registry restart rebuilds state from the journal. A torn/incomplete journal tail is intentionally preserved and blocks writes; this implementation does not automatically truncate or repair it. A documented, reviewed operator recovery procedure with a preserved original and independent verification remains required before production use.

**Deployment boundary:** the lock file and append journal coordinate cooperating processes on a compatible local filesystem only. They do not provide consensus, cross-host atomicity, split-brain protection, or a supported NFS/cloud-shared-volume guarantee. Remote workers remain blocked pending a durable authenticated shared coordinator and sink-side fencing.
