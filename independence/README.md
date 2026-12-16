# Independence Layer

Pure-standard-library implementation of a versioned packet envelope, Lamport logical clock, and coordinator-gated SQLite ledger.

## Current contract

- Canonical UTF-8 JSON with sorted keys, compact separators, and NaN/Infinity rejection.
- Packet schema version, producer, message ID, causal parents, logical timestamp, payload digest, authorization-context reference, idempotency key, and side-effect class.
- Thread-safe per-process Lamport clock.
- SQLite WAL + FULL synchronous mode and `BEGIN IMMEDIATE` for atomic local commits.
- Coordinator identity gate on append.
- Unique message IDs and idempotency keys; exact duplicate delivery returns the original entry.
- Causal parents must already be committed.
- Per-producer logical counters must increase.
- SHA-256 hash chain with full replay verification.
- Failure injection before COMMIT for rollback testing.

## Run

```sh
python -m unittest discover -s independence/tests -v
```

## Explicit limits

This is a single-host transactional ledger, not distributed consensus or a multi-host replicated log. The coordinator ID is an API-level caller assertion, not authenticated identity; production must place this API behind an independently authenticated coordinator boundary. The authorization-context field is a reference only and does not itself verify authorization. Packet side-effect labels are metadata; this module does not execute effects. Hash-chain verification detects alteration but does not prevent a privileged filesystem/database administrator from rewriting the database and recomputing the chain. Production tamper evidence needs independently retained signed checkpoints or an external witness, without weakening the default-deny egress policy.

The nonce/replay guarantees are bounded by the local SQLite database's persistence and backup/restore discipline. There is no network transport, replication, key management, signature verification, telemetry, cloud dependency, or external contact in this module.
