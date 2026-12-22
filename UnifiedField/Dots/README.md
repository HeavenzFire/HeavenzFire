# HeavenzFire Dots — Core v0.1

HeavenzFire Dots is the proposed persistent, self-hosted agent supervisor for the HeavenzFire hybrid system. This first increment is deliberately a **local durable task core**, not an autonomous tool executor.

## Existing system integration

- **PeerLink** remains the authenticated transport and bounded inference-worker queue.
- **LocalOrchestrator** remains the specialist/DAG execution engine.
- **HeavenzFire MCP** remains the controlled workstation interface.
- **Dots Core** adds durable scheduled work, explicit task approval, worker leases, and an integrity-checked local event journal.
- **Muse / independent verifier** remains outside the core's self-attestation path.

Dots should call existing subsystems through narrow adapters. It must not duplicate PeerLink transport, bypass LocalOrchestrator admission controls, or turn an inference worker into a privileged workstation process.

## Current implementation

`dots-core.cjs` provides:

- Local append-only JSONL journal with SHA-256 hash chaining and fsync per event.
- Fail-closed replay on malformed records, sequence gaps, or hash mismatch.
- Task creation with bounded JSON payloads and idempotency keys.
- Explicit approval before tasks enter the runnable queue.
- `runAt` scheduling using Unix epoch milliseconds.
- Leased task claims, lease expiry/requeue, and lease-owner-only completion/failure.
- Cancellation and task/status inspection.
- Node.js built-ins only; no external network calls, analytics, telemetry, or hosted dependency.

## Run tests

```sh
node --test UnifiedField/Dots/dots-core.test.cjs
```

## Example

```js
const { createDotsCore } = require('./dots-core.cjs');
const dots = createDotsCore({ journalPath: './state/dots-events.jsonl' });
const task = dots.createTask({
  title: 'Review a local project',
  type: 'review',
  input: { project: 'HeavenzFire' }
});
dots.approveTask(task.id, {
  approvedBy: 'local-operator',
  reason: 'Explicitly approved read-only review'
});
const lease = dots.claimNext('local-worker-1');
// A separate, bounded adapter performs the approved work.
// The core itself does not execute shell commands, browse, or modify repositories.
dots.close();
```

## Security and evidence boundaries

- Approval metadata in v0.1 is an operator assertion, **not a cryptographic identity proof**. Production adapters must require the existing trusted-approval/DPAPI or equivalent independently validated approval path before dispatching side effects.
- The journal is hash-chained, not digitally signed. A local attacker able to rewrite the entire journal can recompute the chain; use signed checkpoints or independent anchoring before claiming tamper-proof custody.
- Journal records are append-only in this increment. Logical task cancellation does not erase historical events. Retention, compaction, encrypted-at-rest storage, and user-directed memory deletion require a separately reviewed design.
- No automatic network dispatch, GitHub writes, shell execution, browser actions, spending, outreach, publication, credential access, or destructive operation is implemented.
- Scheduled work is due-time eligible, not a real-time guarantee. A supervisor must be running and poll `claimNext` for work to start.
- This module does not prove worker isolation, machine availability, model quality, or real-world task completion.

## Next increments

1. Add a loopback-only supervisor service and health/status endpoint.
2. Add adapter contracts for PeerLink and LocalOrchestrator with capability allowlists and bounded concurrency.
3. Bind side-effecting capabilities to cryptographically verifiable, task-digest-scoped, expiring human approvals; implement owner-only pause/kill control and exercise it.
4. Add explicit-consent memory records with retention and deletion semantics that do not confuse tombstones with physical erasure.
5. Add an independent verifier that checks journal records, source commit, test outputs, CI runs, and worker evidence.
6. Add a dashboard only after the service API and threat model stabilize.

## Verification status

The unit tests cover local queue lifecycle, approval gating, due-time scheduling, idempotency, lease ownership/expiry, recovery, and journal tamper detection. They do not prove production deployment, multi-machine behavior, cryptographic approval identity, OS isolation, or independent verification.
