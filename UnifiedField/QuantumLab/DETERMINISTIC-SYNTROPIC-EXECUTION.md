# Deterministic and Syntropic Execution Contract

Status: implementation contract v0.2 for the QuantumLab sixteen-role orchestrator. Deterministic mode constrains task scheduling and evidence structure. It does not make probabilistic model output byte-identical or establish semantic correctness.

## 1. Execution modes

### Concurrent mode

- Remains the default for existing callers.
- Uses the existing bounded DAG scheduler with a maximum concurrency of four.
- Completion and observer-event ordering can vary; the report labels this mode best-effort.

### Deterministic mode

- Requires a caller-supplied run ID containing 8–128 safe characters.
- Requires `maxParallel=1`; eligible roles dispatch in stable `ROLES` array order while respecting dependencies.
- Requires `persistCheckpoints=true`; a unique journal is opened with exclusive-create semantics. Reusing a run ID is rejected before model invocation.
- Accepts an injected clock for tests and normalizes timestamps to ISO-8601.
- Canonicalizes and hashes the goal, endpoint, model, role/model map, execution mode, concurrency, token limit, and timeout.
- Appends checkpoint metadata as JSONL with a monotonically increasing sequence and SHA-256 hash chain. Journal verification checks schema, run ID, sequence, previous hash, and record digest.
- Records that model output is not guaranteed to be bitwise identical across runs.

## 2. What is and is not deterministic

Given the same canonical inputs, a pinned dependency graph, and stable prerequisite outcomes, deterministic mode fixes the orchestration envelope: role selection order, dependency constraints, validation decisions, and checkpoint sequence.

Model-generated text is not guaranteed to be byte-identical across runs. Provider versions, quantization, hardware, kernels, context packing, and hidden sampling behavior can change outputs. A temperature setting is an inference parameter, not proof of deterministic model behavior.

## 3. Existing quality and safety gates retained

- The sixteen-role dependency DAG remains the role registry and source of dependency ordering.
- Concurrency remains bounded to one through four; deterministic mode fixes it at one.
- Role-specific response validators and one bounded targeted repair attempt remain active.
- Refusal, empty, truncated, malformed, or role-insufficient output does not count as a completed role.
- Failed prerequisites block dependent roles.
- Progress-observer failures remain isolated and sanitized before entering reports.
- Model-generated content remains unverified by default.
- The structural quality gate never replaces semantic review. Reports remain `review_required` and `ok=false`; this feature does not authorize merge or release.

## 4. Journal format and integrity

Each journal entry contains the versioned schema, run ID, sequence number, injected timestamp, previous record hash, and an allowlisted progress event. The record hash is computed over canonical JSON before adding its own hash field. The journal is created with mode `0600` and exclusive-create semantics, and each append is flushed with `fsync`.

The verifier rejects a truncated final line, malformed JSON, wrong run identity, non-contiguous sequence, previous-hash mismatch, or record-hash mismatch. The journal records progress metadata; the run report separately retains per-role response hashes. A valid journal proves only that the retained journal is internally consistent, not that model output is true or that another process independently ran.

Checkpoint files are scoped to the QuantumLab workspace. Directories that resolve outside that workspace are rejected. Keep the report/journal directory private and do not commit personal run reports or local model outputs.

## 5. Acceptance tests

1. Same fixture, fixed clock, and fixed run ID produce the same canonical input digest and stable sequential role-start order.
2. A changed goal or execution setting changes the canonical input digest.
3. Duplicate run IDs are rejected before model invocation.
4. Deterministic mode rejects concurrency above one and rejects missing durable checkpoint configuration.
5. Concurrent mode remains labeled best-effort and makes no event-order reproducibility claim.
6. Tampered, truncated, malformed, or out-of-order journals fail verification.
7. Role refusal, truncation, specificity failure, or prerequisite failure retains the existing fail-closed behavior.
8. A valid deterministic journal does not change `review_required`, semantic-review, or release decisions.

## 6. Non-goals and release boundaries

- No claim that the underlying ChatGPT/GPT model weights or architecture have changed.
- No claim of bit-for-bit model determinism.
- No automatic launch of sixteen or seventy-two model processes to represent logical roles.
- No public exposure of loopback services, approval bypass, merge, or deployment authority.
- No execution of model-generated commands or physical actions.
- No inference that more agents, tokens, or parallelism means more intelligence or progress.

## 7. Operator invocation

Concurrent mode remains the default:

```sh
node UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs "bounded review goal"
```

Deterministic mode requires a unique caller-supplied run ID:

```sh
node UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs "bounded review goal" --execution-mode=deterministic --run-id=review-fixture-0001
```

The CLI retains the existing endpoint, model, role-model map, concurrency, token, timeout, and observer flags. Deterministic mode defaults to concurrency one; explicitly supplying a conflicting concurrency value is rejected.
