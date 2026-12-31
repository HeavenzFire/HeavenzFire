# Non-linear DAG prototype v0.1

This prototype keeps the base dependency graph acyclic and models feedback as explicit, bounded edges that can invalidate a target node and its downstream dependents.

## Contract

- Nodes and dependencies are normalized deterministically; the base DAG is cycle-checked.
- Ready-node order is stable and topological.
- Feedback is allowed only over an explicitly configured `from -> to` edge with a finite iteration cap.
- Revisions invalidate the target and all downstream outputs; earlier upstream completions remain reusable.
- Every task attempt consumes the task-count budget, including feedback retries.
- Estimated token usage is reserved before a task starts. Actual token usage and reported duration are charged on completion; crossing a hard budget halts further admission.
- A configurable max-parallel cap is enforced by the state machine.
- Every state transition is written to a SHA-256 chained event journal. Replay verifies the chain and reapplies the exact transitions.

## Test

```sh
node --test Commander/workers/nonlinear-dag-prototype.test.cjs
```

## Expert gaps / not yet production-ready

1. **Durability:** the module returns an event journal but does not persist/fsync it. A caller must store the journal and checkpoint atomically.
2. **Distributed execution:** no lease, fencing token, worker ownership, or cross-process compare-and-swap exists.
3. **Exactly-once inference:** external provider side effects cannot be rolled back; the caller must use idempotency keys and reconcile uncertain outcomes.
4. **Budget enforcement:** estimated tokens are admission hints. Actual overruns are detected after completion; the caller must also enforce provider-side output limits.
5. **Wall-clock enforcement:** duration is charged from the completion event. This module does not cancel a running task at the deadline.
6. **Feedback quality:** feedback is caller-supplied and policy-gated by an allowlisted edge; there is no independent reviewer or semantic quality oracle inside this prototype.
7. **Scheduling:** ready-node selection is deterministic, but there is no fairness, priority aging, adaptive concurrency, or starvation proof.
8. **Independent review:** tests are local contract checks, not an independent implementation review or production qualification.

No inference provider, network, filesystem, or external worker is invoked by this module.
