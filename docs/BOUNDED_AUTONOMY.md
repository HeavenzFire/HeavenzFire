# Bounded autonomy control plane

## Purpose

Add safe, deterministic autonomy to the repository's worker swarm without giving workers blanket authority. This first slice is a dependency-free reference implementation: a ternary policy evaluator and an event-driven bounded in-memory queue.

## Ternary policy

- `-1 / REJECT`: explicitly outside the allowlist, capability grant, reversibility rule, or resource budget.
- `0 / DEFER`: required evidence is missing or ambiguous. Do not execute.
- `+1 / APPROVE`: the request is inside the configured pre-authorized envelope.

The policy is fail-closed. Unknown actions, ungranted capabilities, irreversible work, external consequences, and resource overruns are rejected. Missing idempotency or input-digest evidence defers.

## Scheduling

`BoundedEventQueue` is event-driven: work is enqueued when an event arrives and claimed when a worker has capacity. It has a hard pending limit, deduplicates identical event keys, rejects conflicting payload reuse, and orders tasks by descending priority then task ID. It does not spin, poll, create processes, or execute task payloads.

## Worker integration contract

1. Convert each event into an immutable task envelope with a stable task ID, idempotency key, and input digest.
2. Enqueue only after validating the event schema.
3. Evaluate the request against a versioned `CapabilityPolicy` immediately before dispatch.
4. Execute only APPROVE decisions in a separate least-privilege sandbox with OS/container limits.
5. Treat DEFER as quarantine/escalation and REJECT as a terminal denied decision.
6. Record the decision, policy version, input digest, worker identity, resource usage, and output digest.
7. Validate outputs before caching. Cache keys must include input digest, policy/config version, and toolchain version.
8. Apply bounded retries with deterministic backoff; move exhausted or stalled tasks to a dead-letter queue. Never retry non-idempotent actions automatically.
9. Promote worker-produced changes only through tests, review, and protected-branch controls.

## Autonomy boundaries

The prototype intentionally does not execute shell commands, deploy, merge, change permissions, access credentials, send messages, spend money, delete data, or perform other external/irreversible actions. Those require a separate, explicit authorization path and platform-enforced controls. A ternary decision is not a security boundary by itself.

## Resource efficiency and determinism

Use event-triggered dispatch instead of idle polling; bound pending and in-flight work; batch only compatible deterministic tasks; prefer the least expensive capable backend; use fixed seeds and pinned versions; and retain machine-readable evidence. Measure CPU time, peak memory, bytes transferred, wall time, queue wait, retries, and successful outputs per unit of energy before claiming efficiency gains.

## Verification

Run from the repository root:

```sh
python -m unittest tests.test_autonomy_policy -v
```

This is a control-plane foundation, not a production multi-agent runtime. OS isolation, persistent queues, distributed leases, watchdogs, energy measurement, and end-to-end integration remain follow-up work.
