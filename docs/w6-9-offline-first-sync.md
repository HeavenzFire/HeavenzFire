# W6-9 — Offline-first encrypted CRDT sync

## Scope and boundaries
This is a transport-agnostic synchronization core for the Unified Field. It owns
local durable operations and reconciliation; it does not create sockets, discover
peers, or push data without an explicit call to `sync_once(..., online=True)`.
The caller supplies an authenticated peer transport and a 32-byte key.

## Data model
- Operation-based per-key LWW register CRDT with Lamport counters.
- Total order: `(counter, actor, op_id)`; deterministic tie-break gives replica convergence.
- Deletes are tombstones and participate in the same ordering, preventing stale resurrection.
- Duplicate operation IDs are idempotent. The SQLite operation log is the source of truth.
- Each peer has an independent acknowledgement set; unacknowledged operations remain queued.

## Offline and reconnect behavior
- Writes are committed locally in SQLite WAL mode with FULL synchronous durability.
- Offline sync returns without calling the transport. Queue contents survive process restart.
- Online sync pulls remote operations first, merges idempotently, then pushes local unacknowledged operations.
- Only IDs explicitly acknowledged by the peer are removed from that peer's pending view.
- Transport authentication, retry/backoff, peer discovery, and remote durable-ack semantics
  are responsibilities of the transport adapter and must be verified independently.

## Encryption
Sync batches use AES-256-GCM with a fresh 96-bit nonce and fixed protocol AAD.
The key must be provisioned out-of-band by the caller. There is no plaintext fallback.
Key rotation, secure hardware storage, peer identity binding, and forward secrecy are
not implemented by this core. Never reuse a key/nonce pair; the implementation generates
nonces with the OS CSPRNG.

## Conflict policy
This version resolves concurrent updates using deterministic LWW order. It preserves
all operations in the log for audit/replay, but the materialized view exposes only the
winner. This is appropriate for single-value registers, not collaborative rich-text
editing, financial ledgers, or workflows where losing either edit is unacceptable.
Those domains require a domain-specific CRDT or explicit human conflict resolution.

## Quantum/classical boundary
CRDT operations are classical deterministic state. Quantum-classical workers may
produce candidate results locally, but only validated classical operation records
enter this sync log. This module does not claim quantum advantage or use quantum
simulation to decide conflicts.

## Verification
Run:
```sh
python -m pip install cryptography
python -m unittest tests.test_task_ledger tests.test_public_evidence tests.test_sync_crdt -v
```
The test suite covers offline no-network behavior, persistence-ready operation
queues, convergence, tombstones, duplicate delivery, Lamport advancement,
AES-GCM round-trip/tamper rejection, and pull-before-push reconciliation.
