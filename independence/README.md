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


## Cryptographic coordinator identity (v2 ledger entries)
- Coordinator commit requests require a CoordinatorProof HMAC-SHA256 credential. The proof is domain-separated and binds coordinator ID, key ID, message ID, idempotency key, exact canonical packet SHA-256, issue/expiry times and a single-use nonce.
- Default keyring policy in tests: maximum proof lifetime 300 seconds and 5 seconds clock skew. Production values must be selected for the deployment clock model.
- The keyring checks key validity windows, coordinator binding, MAC using constant-time comparison, expiry, revocation and request binding.
- Nonces are consumed in the same SQLite BEGIN IMMEDIATE transaction as the append. The nonce index is checked against committed proofs during verification and before new appends.
- Ledger entry v2 hashes both packet bytes and coordinator-proof bytes. Legacy v1 entries remain hash-chain verifiable but are explicitly not cryptographically authenticated; verify_coordinator_authentication() returns false when legacy entries exist.
- Key rotation uses a new key ID. Retain revoked/retired key records for historical verification; revocation blocks new commits but does not invalidate proofs issued before the revocation time.

## Trust model and limits
- This is symmetric HMAC authentication, not asymmetric signatures, public-key identity, or non-repudiation. Any party holding a coordinator secret can impersonate that coordinator to this keyring.
- Inject at least 32 random bytes per key from an OS-protected secret store or deployment secret manager. The keyring keeps key material in process memory only. No secrets are stored in the SQLite ledger, packet, proof, logs, or repository.
- Secret generation/escrow, secure storage, distribution, rotation workflow, hardware-backed keys, and external identity-provider integration are not implemented.
- actor_id is a caller assertion; it is not the trust anchor. The MAC credential is the cryptographic check. auth_context_ref remains a reference, not a permission evaluator.
- For independently verifiable identities and non-repudiation, a future version should use an audited asymmetric-signature implementation (e.g. Ed25519) and a separately governed public-key registry. No third-party crypto dependency is introduced here.
- No network transport, replication, distributed consensus, telemetry, cloud, or egress is added.
