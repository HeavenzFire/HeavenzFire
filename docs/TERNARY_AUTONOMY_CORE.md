# Ternary Autonomy Core — v1

## Scope
A small, deterministic task-runtime prototype. It demonstrates ternary state
classification, canonical task hashing, allowlisted handler capabilities,
bounded retries, task budgets, idempotency keys, deterministic queue ordering,
and an append-only in-memory audit sequence.

## Safety model
- Default actions are limited to `inspect`, `analyze`, and `test`.
- The core does not execute shell commands, make network requests, load dynamic
  plugins, change permissions, deploy, publish, or mutate external systems.
- A task with a disallowed action is quarantined and rejected.
- A handler that repeatedly fails is quarantined after the configured retry
  budget.
- Task count, serialized payload size, and retry count are bounded.
- Handlers are explicit capabilities. Registering a handler grants that
  handler's code authority; callers must keep handlers narrowly scoped.
- The runtime is single-dispatch and in-process. It is not an OS sandbox and
  does not provide hard CPU, memory, filesystem, or wall-clock isolation.

## Determinism
Task payloads are serialized as canonical JSON (sorted keys, compact separators,
no NaN/Infinity) and SHA-256 hashed. Queue order is priority descending, then
task ID ascending. A seed is passed unchanged to the handler; handlers must
themselves be deterministic for reproducibility.

## Ternary semantics
Values map to `-1`, `0`, or `+1` using a configurable neutral threshold.
This is a software representation; it does not imply ternary physical hardware
or a performance advantage.

## Run
```bash
python -m unittest tests.test_ternary_autonomy_core -v
```

## Next engineering stage
Add a process/container worker adapter with explicit CPU, memory, time, network,
and filesystem limits; persist audit events; add cancellation and lease expiry;
then benchmark energy and throughput against a baseline. Do not describe the
prototype as production-safe until those controls are implemented and tested.
