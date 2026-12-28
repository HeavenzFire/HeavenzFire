# Atomic Token Budget and Exact-Input Cache v1

**Status:** Branch implementation increment; runtime integration and execution tests remain pending.
**Scope:** One local filesystem shared by cooperating processes. This is not a distributed budget service.

## Atomic token budget

Module: `shared/runtime/atomic-token-budget.cjs`

The ledger provides:

- Exclusive-create lock acquisition for cooperating local processes.
- Append-by-atomic-replacement of a canonical JSON event ledger.
- SHA-256 chained events; verification fails closed on malformed, reordered, or modified events.
- Idempotent reservation IDs bound to task, attempt, per-attempt ceilings, and task ceilings.
- Aggregate global input, output, and total-token ceilings.
- Aggregate per-task input/output ceilings across retries.
- Settlement against actual reported usage; usage above the reservation is rejected.
- Explicit release of unused reservations; released reservations do not count as consumed usage.
- Retry attempts are separate reservations and every settled attempt remains in cumulative usage.

Each call must be made at the execution boundary before provider dispatch. The caller must pass the exact upper bound for the input and output token usage. On completion, settle with backend-reported usage. On a known pre-dispatch cancellation, release the reservation. If a process crashes after dispatch but before settlement, the reservation remains held. This is intentionally conservative: automatic expiry could permit budget overspend when a provider completed work but the local process lost its response. Recovery requires operator reconciliation against provider usage evidence.

The lock is deliberately not stolen when its metadata is malformed. A process crash between exclusive file creation and durable owner metadata can therefore require manual lock recovery. Do not delete a lock based only on age.

The ledger rewrites the bounded JSON state atomically and currently caps the file at 16 MiB. This is appropriate only for modest local budgets. A long-running/high-volume service needs a separately designed transactional store or segmented, verified append-only journal before this ceiling is approached.

## Exact-input cache benchmark

Module: `shared/runtime/benchmarks/exact-input-cache-benchmark.cjs`

The cache key is SHA-256 over policy digest plus exact input bytes. A changed input or policy digest is a miss. Stored outputs retain a provenance string and output digest. LRU eviction is bounded by entry count and estimated payload bytes.

The byte counter includes input, output, and provenance UTF-8 bytes, but excludes JavaScript Map/object overhead and allocator fragmentation. It is therefore a payload-retention bound, not a hard process-RSS bound. The benchmark uses synthetic data and performs no model inference, network calls, or paid operations.

## Test commands

```sh
node --test shared/runtime/atomic-token-budget.test.cjs
node --test shared/runtime/benchmarks/exact-input-cache-benchmark.test.cjs
node shared/runtime/benchmarks/exact-input-cache-benchmark.cjs
```

The atomic budget tests include concurrent child-process reservations, global oversubscription prevention, retry accounting, task-level ceilings, idempotency conflicts, over-ceiling settlement, release behavior, and tamper detection.

## Required integration gates

Before describing the orchestrator as budget-enforced:

1. Reserve input/output token ceilings immediately before every inference dispatch, across local and remote backends.
2. Derive conservative token ceilings from the actual tokenizer/backend; if exact tokenization is unavailable, use a documented byte-to-token safety bound and abstain if it cannot be established.
3. Bind reservation identity to immutable task input, policy digest, backend, model/config digest, and attempt number.
4. Settle from authoritative backend usage counters; do not infer actual usage from output length when provider counters exist.
5. Keep provider usage reconciliation for interrupted or ambiguous attempts. Never automatically release an uncertain dispatched attempt.
6. Prove all dispatch paths use the same ledger and cannot bypass admission.
7. Add fault-injection tests for process termination at every boundary: before reserve, after reserve, after dispatch, after provider completion, during settlement, and during atomic replacement.
8. Benchmark lock contention, ledger rewrite cost, and cache hit/miss throughput at representative scale. Record raw artifacts and p50/p95, not only a single timing.
9. Obtain independent review of the ledger recovery, Windows filesystem semantics, and multi-process behavior.

## Current verification boundary

Code has been committed to the authorized branch, and remote file readback confirms the files exist. No CI workflow run was returned for the commit. The local workstation is on a different branch with 27 dirty tracked files; it was not changed or used to claim tests for this branch. The local orchestrator status also reports insufficient memory headroom for its configured worker admission. Therefore no runtime test count, performance result, or production-readiness claim is made here.
