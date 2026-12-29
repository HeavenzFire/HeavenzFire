# Dot lifecycle hardening

UnifiedField/Dots/dot-lifecycle.cjs provides a durable six-state lifecycle: PENDING, LEASED, RUNNING, COMMITTED, FAILED, and DEAD_LETTER.

- Every transition is appended to a local JSONL write-ahead log, flushed with fsync, and linked by a SHA-256 hash chain. Startup validates the chain; a torn final line is truncated, while a malformed complete event fails closed.
- Leases use monotonically increasing fencing epochs. Expired leases are reclaimed before a new lease is granted; stale workers cannot heartbeat or commit after reassignment.
- Heartbeats extend only the current owner/epoch lease.
- Retry delays use capped exponential backoff with deterministic SHA-256 seeded jitter. The chosen retry timestamp is persisted, so replay preserves the exact schedule.
- maxAttempts counts lease attempts. Exhausted retryable work enters DEAD_LETTER with a reason; non-retryable failures enter FAILED.
- Commit idempotency keys are globally unique in the WAL. Repeating the same key and result returns the original receipt; changing the result or reusing the key conflicts.
- drain() stops new leases and resolves only after all leased/running Dots finish, or returns false on timeout. Call it before close() during shutdown.
- Audit receipts expose transition sequence, event type, Dot ID, timestamp, and event hash.

Operational boundary: one lifecycle instance is the authoritative writer for its WAL. Workers should call the coordinator API; do not open the same WAL from multiple independent writer processes. The WAL is local-filesystem durability, not a distributed database or cross-host consensus service. Keep the journal on a local disk with restrictive OS permissions.

Verification: node --test UnifiedField/Dots/dot-lifecycle.test.cjs exercises worker kill/recovery, lease reassignment/fencing, poison-Dot dead-lettering, non-retryable failure, idempotent commit, deterministic retry replay, graceful drain, WAL tamper rejection, and a 10,000-Dot durable-intake benchmark with measured P95 latency. The 10k benchmark measures durable intake only, not 10k simultaneous workers or 10k full inference runs.