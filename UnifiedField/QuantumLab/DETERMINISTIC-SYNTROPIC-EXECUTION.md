# Deterministic and Syntropic Execution Contract

Status: design contract v0.1. This document defines measurable guarantees for the HeavenzFire orchestration layer. It does not claim that a probabilistic language model becomes mathematically deterministic or that the current deployment is always-on.

## 1. Terms

### Deterministic execution envelope

Given the same canonical input, pinned configuration, dependency outputs, and deterministic tool results, the orchestrator must produce the same task graph, dispatch order, validation decisions, and evidence-ledger structure.

Model-generated text is not guaranteed to be byte-identical across runs, even at temperature 0. Provider versions, quantization, hardware, kernels, context packing, and hidden sampling behavior can change outputs. The system must record these variables and must never label model text itself as deterministic proof.

### Syntropic coordination

"Syntropic" is an engineering objective, not a claim of a new physical law or a property of the model. It means that coordination should increase useful, verified system capability while reducing avoidable duplication, contradiction, rework, and resource waste.

Measure it through:
- verified acceptance criteria completed per unit of inference time and token cost;
- duplicate task rate and rejected replay rate;
- contradiction rate between role outputs and trusted evidence;
- rework rate after independent review;
- percentage of claims linked to retained evidence;
- recovery time after a worker or service failure;
- bounded resource use and useful work completed per unit of memory.

## 2. Existing foundations

The current QuantumLab orchestrator already has:
- a 16-role dependency DAG and bounded concurrency (maximum 4);
- temperature 0 for primary role calls and targeted repairs;
- role-specific response contracts and structural validators;
- dependency blocking when prerequisites are not accepted;
- runtime-evidence contradiction checks;
- append-only JSONL checkpoints with SHA-256 integrity verification;
- versioned `heavenzfire.packet.v1` proposal packets for non-empty role outputs, binding canonical run inputs, role prompts, prerequisite outputs, and response hashes;
- a monotonic logical packet/event clock and `heavenzfire.ledger-event.v1` journal with exclusive writer locking, fsync, restart replay, and hash-chain verification when checkpoint persistence is enabled;
- a `coordinationLedger` report section whose integrity is included in the structural quality gate; proposal packets remain uncommitted until independent attestations and explicit coordinator authorization exist;
- LOKI as an adversarial-verifier role with no execution or release authority;
- a release gate that remains HOLD pending independent semantic and integration evidence.

The 16 roles are logical specialists, not 16 continuously running model processes. GitHub Actions validation jobs are not persistent AI agents.

## 3. Required determinism controls

1. **Canonical input:** normalize and hash the goal, runtime evidence, role/model map, system prompt, and execution configuration. Preserve the exact canonical payload with each run.
2. **Pinned execution profile:** record model identifier and digest/version when available, inference endpoint identity, runtime version, context limit, temperature, token limit, timeout, and concurrency.
3. **Stable scheduling:** provide a deterministic mode with concurrency 1 and stable topological dispatch order. Concurrent mode is explicitly best-effort and must not claim identical event ordering.
4. **Explicit identity:** accept a caller-supplied run ID / idempotency key with strict validation; reject reuse when a prior run or checkpoint journal already exists. Generate a random ID only when the caller does not provide one.
5. **Clock injection:** use one injected clock for run timestamps and tests. Wall-clock timestamps are metadata, not ordering authority; sequence numbers define ledger order.
6. **Stable evidence:** sort canonical maps and evidence records before hashing. Store content hashes for prompts, role outputs, reports, and checkpoint journals.
7. **No hidden success:** structural acceptance, model confidence, and a role's assertion are not independent verification. Only retained test artifacts or trusted runtime observations can establish a verified claim.
8. **Replay classification:** report whether a run is fully replayable, structurally replayable, or non-replayable because a provider/model/tool result is unavailable.

## 4. Syntropic coordination controls

- One canonical task ID per requested outcome; retries reuse that ID and cannot create duplicate side effects.
- Specialists receive only the goal, required evidence, and completed prerequisite outputs.
- LOKI may challenge claims and propose safe negative tests; it cannot execute, approve, dispatch, or release.
- Evidence Auditor distinguishes ASSERTED, VERIFIED, CONTRADICTED, and UNKNOWN.
- Synthesis reconciles contradictions and unresolved dependencies instead of averaging or hiding them.
- Release Manager keeps HOLD if any required evidence, security gate, or semantic review is missing.
- Concurrency is increased only when measured throughput improves without unacceptable memory pressure, error rate, or review degradation.

## 5. Reported coordination metrics

The run report emits `coordinationMetrics` under schema `heavenzfire.coordination-metrics.v1`:
- completion, blocked, review-required, and failed role rates;
- repair-attempt rate;
- duplicate response count/rate based on identical non-empty response SHA-256 values;
- contradiction count/rate from validator findings;
- verified runtime evidence coverage (null when no evidence records were supplied);
- total and mean inference duration where the provider returned a duration.

It also emits `resourceMetrics` under schema `heavenzfire.resource-metrics.v1`, with process RSS/heap snapshots and CPU deltas. These are local process measurements, not cloud-fleet utilization.

These metrics are diagnostics, not a single syntropy score and not proof of correctness. A high completion rate can still contain semantically wrong output; a duplicate response may be appropriate in some workflows; and evidence coverage measures supplied evidence records, not the truth of every claim. Interpret them alongside retained artifacts and independent review.

## 6. Acceptance tests

A deterministic profile is not accepted until tests demonstrate:

1. Same canonical fixture + fixed clock + fixed run ID produces identical task graph, dispatch order, normalized report (excluding explicitly volatile provider metadata), and content hashes.
2. Different input or configuration changes the canonical input hash.
3. Duplicate run IDs are rejected before model invocation or side effects.
4. Deterministic mode dispatches one eligible role at a time in stable DAG order.
5. Concurrent mode is labeled best-effort and makes no event-order reproducibility claim.
6. Missing, malformed, duplicate, or contradictory evidence fails closed.
7. A provider/model output change cannot silently change a VERIFIED evidence record.
8. LOKI cannot call execution, mutation, or release interfaces.
9. A failed prerequisite blocks dependents; retry does not duplicate completed side effects.
10. Release remains HOLD without independent end-to-end and semantic evidence.

## 7. Required run-report fields

Every run should record:
- schema version, run ID, idempotency key, canonical input SHA-256;
- execution mode and deterministic-guarantee scope;
- ordered role IDs and dependency edges;
- model/provider/runtime identity and inference settings;
- start/end timestamps plus monotonic sequence numbers;
- prompt and output hashes, role status, retry count, and evidence references;
- checkpoint-journal hash and validation result;
- coordination packet IDs and hashes, logical tick, ledger head hash, durable journal path/hash, and integrity result;
- syntropy metrics listed in section 1;
- explicit release decision and unresolved evidence gaps.

## 8. Non-goals and safety boundaries

- Do not claim to modify the underlying ChatGPT/GPT model weights or internal architecture.
- Do not claim bit-for-bit model determinism unless the provider/runtime explicitly guarantees it and a replay test proves it.
- Do not launch 16 or 72 local model processes to represent logical roles.
- Do not expose loopback services publicly or bypass approval gates.
- Do not execute model-generated shell commands, code changes, or physical actions without a separate policy-controlled executor and explicit authorization.
- Do not equate more agents, more tokens, or more parallelism with more intelligence or progress.

## 9. Implementation sequence

1. Add deterministic execution mode, stable run identity, injected clock, and canonical input hashing to the QuantumLab orchestrator.
2. Add regression tests for replay identity, scheduling, duplicate-run rejection, and clock control.
3. Add a versioned evidence ledger and syntropy metrics to the run report.
4. Add idempotent task dispatch and bounded retry/recovery across PeerLink and the local inference fabric.
5. Run adversarial, failure-injection, and resource-bound tests; publish artifacts and retain release HOLD until independent review passes.
