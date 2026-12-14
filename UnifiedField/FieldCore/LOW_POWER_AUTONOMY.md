# Low-Power Ternary Autonomy Core

**Status:** deterministic admission and backend-selection primitives; not yet wired into live dispatch.

## Decision model

- `+1`: allow dispatch only when the action is allowlisted, evidence is verified and referenced, the safety interlock is enabled, isolation is verified, and resource budgets are satisfied.
- `0`: abstain when evidence, safety state, isolation, or resource budgets are unknown or incomplete.
- `-1`: deny explicit policy violations, kill-switch activation, budget overruns, invalid scopes, and irreversible actions.

The module is pure: no clock, filesystem, network, model calls, or side effects.

## Human-out-of-the-loop boundary

Routine **read-only** and **bounded compute** actions may run without per-task human approval only when pre-authorized by an explicit action allowlist, a trusted `riskByAction` classification that matches the request, and every deterministic gate passes. Callers cannot downgrade a write or external effect by relabeling its risk class. Reversible writes and external effects require task-scoped approval. Irreversible actions are denied by this autonomous execution path. A policy decision is not proof that execution occurred or that evidence is authentic.

## Event-driven bounded queue

`createDeterministicEventQueue` provides a bounded in-memory queue with no polling loop or background worker. It orders by descending priority and stable task ID, suppresses duplicate event keys until acknowledged, and rejects reuse of an event key with a different payload digest. The queue only stores and claims envelopes; it never executes task payloads. A durable task ledger must own cross-process idempotency and recovery.

## Power-aware backend choice

The selector chooses the eligible backend with the lowest declared energy-per-task estimate, then lowest latency, then stable backend ID. It excludes unhealthy, saturated, over-budget, or capability-incompatible workers. It does not claim measured energy savings: estimates must be calibrated against actual wall-power or platform energy telemetry and reported alongside task completion and latency.

## Integration boundary

This first increment is deliberately an admission library, not an auto-dispatch switch. The next integration step is to call it at the Agent Hive dispatch boundary, persist its decision and input digest, and ensure a `0` or `-1` result cannot reach a worker. The existing Hive explicit-approval gate remains in force until that integration has separate tests and review.

## Verification

```sh
node --check UnifiedField/FieldCore/autonomy-core.cjs
node --test UnifiedField/FieldCore/autonomy-core.test.cjs UnifiedField/FieldCore/deterministic-event-queue.test.cjs
```
