# Atomic Coordination Contract v0.1

Status: isolated implementation branch; not yet integrated into the 16-role orchestrator or any deployed worker.

## Governing invariant

A generator may propose. A verifier may attest or reject. An adversary may challenge. Only the coordinator may commit, and only with a complete evidence record.

## Components

- `coordination-contract.cjs`: packet validation, logical clock, state machine, append-only provenance ledger, and commit gate.
- `coordination-contract.test.cjs`: deterministic fixture tests for role separation, challenges, dependencies, idempotency-key reuse, recovery, restart replay, and tamper detection.

## Packet contract

Every packet uses schema `heavenzfire.coordination-packet.v1` and includes:
- unique `packetId`;
- stable `taskId`;
- per-retry `attemptId`;
- `kind`, authorized `actor`, and strictly increasing `logicalTick`;
- object payload and optional dependency task IDs.

Packet IDs are persisted in the event journal and rejected after restart if replayed. Logical ticks are ordering authority; wall-clock timestamps are intentionally not used for ordering. The kernel requires an `authorizePacket` callback and records its authenticated `principalId`; an actor label in the packet is not identity proof. Production wiring must bind that callback to authenticated transport credentials and role policy. The test fixture uses an explicit fake principal and is not an authentication test.

## State transitions

- `PROPOSAL`: generator creates a task attempt and binds the proposal payload hash.
- `ATTESTATION`: verifier accepts or rejects only when its evidence hash binds to the proposal hash.
- `CHALLENGE`: adversary records a bounded finding. An unresolved challenge blocks verification and commit.
- `CHALLENGE_RESOLUTION`: verifier records a resolution plus an evidence hash. A resolved challenge returns the attempt to the proposal/verification gate; a dismissed challenge fails the attempt closed.
- `COMMIT`: coordinator only; requires VERIFIED state, resolved challenges, committed dependencies, and a previously unused idempotency key.
- `INTERRUPT` then `RECOVER`: coordinator marks an in-flight attempt interrupted, then creates a new attempt ID. Prior attempts remain in the ledger and state snapshot; they are never overwritten.

A rejected verification moves the attempt to FAILED. Recovery is allowed only from FAILED or INTERRUPTED, never from a live PROPOSED or unresolved CHALLENGED state.

## Atomic ledger contract

Each accepted packet transition produces one event containing:
- packet ID, task ID, attempt ID, actor, event type, and packet logical tick;
- monotonically increasing ledger sequence;
- predecessor hash and SHA-256 hash of the canonical event;
- complete post-transition state snapshot.

The event is appended as one JSONL record and fsynced before in-memory state advances. On startup, the kernel validates the entire chain and restores the last state snapshot, clock, sequence, and packet-ID set. Malformed, truncated, reordered, or modified records fail closed.

## Deliberate limits

- The kernel is single-writer within one process. It does not provide a distributed lock or multi-host consensus. Do not point multiple active writers at the same ledger path.
- Hash chaining is tamper-evident, not tamper-proof. An attacker who can rewrite the whole file can recompute the chain. Protected storage, access controls, and externally anchored checkpoints remain necessary.
- A COMMIT event records coordinator authorization and reserves an idempotency key. It does not itself execute an external side effect or guarantee exactly-once behavior across arbitrary services. The eventual executor must use a transactional outbox or a downstream API with durable idempotency support.
- This module is not yet wired into the 16-role orchestrator, n8n dispatcher, cloud worker, or local ZDH runtime.
- GitHub Actions workflow run 1181 completed successfully on code commit `55c7724ffbbb2c352462206413956ec32d561487`: the Unified Field integration job passed **70/70 Node tests** (including all 9 coordination-contract tests), syntax checks passed, and the Windows PowerShell parse job passed. This validates the isolated module and existing integration suite; it does not establish orchestrator integration or hybrid runtime behavior.

## Local verification

From `UnifiedField/QuantumLab`:

```powershell
node --check .\coordination-contract.cjs
node --test .\coordination-contract.test.cjs
```

Release remains HOLD until the module is integrated, independently reviewed, tested under crash/failure injection, and exercised end-to-end across the hybrid local/cloud boundary.
