# State Replay — Milestone 003

Deterministic, dependency-free Node.js state reconstruction from an append-only event sequence.

## Contract
- Event schema: heavenzfire.state-replay.event.v1.
- Sequence starts at 1 and is contiguous; event IDs are unique.
- SHA-256 hashes bind canonical JSON payloads, identity, sequence, artifact references, and the previous event hash.
- Every event type requires an explicit reducer. Reducers receive cloned inputs and must return JSON-safe state.
- Snapshots bind reconstructed state hash, sequence, and event-chain head.
- Snapshot replay verifies the complete log and confirms the snapshot head matches the log before applying the tail. `replay()` always starts at sequence zero; nonzero cursors are rejected unless callers use `replayFromSnapshot()` with a verified snapshot.
- Migrations are explicit, stepwise, and forward-only. Missing steps fail closed.
- Artifact references are SHA-256 digests. An artifact resolver makes missing artifacts a hard failure.
- Checkpoints support Ed25519 signatures. Unsigned checkpoints are reported as unsigned; callers can require signatures.

## Security boundary
SHA-256 chaining detects corruption and tampering that does not recompute the full chain; it does not authenticate the writer. Use Ed25519-signed checkpoints with a separately trusted public key for authenticity. Keep private keys outside the repository. Reducers are trusted application code and must be deterministic, side-effect-free functions; this module does not sandbox them.

This component is in-memory. Durable storage, filesystem locking, multi-writer coordination, retention, and artifact storage remain integration responsibilities and are not claimed here.

## Run
Requires Node.js 18 or newer; no third-party dependencies.

    node --test UnifiedField/StateReplay/state-replay.test.cjs

## API
appendEvent, verifyEvents, replay, createSnapshot, verifySnapshot, replayFromSnapshot, migrateState, createCheckpoint, verifyCheckpoint.

The component is deliberately separate from UnifiedField/FieldCore/evidence-ledger.cjs: it defines a state-transition log rather than pretending the existing evidence-observation record is already a state mutation log.
