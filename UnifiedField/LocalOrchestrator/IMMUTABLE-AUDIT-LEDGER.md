# Immutable audit ledger

A signed append-only stream backed by the existing WAL compactor. Each entry binds a monotonic sequence, previous hash, actor, action, canonical payload SHA-256, UTC timestamp, entry hash, and Ed25519 signature. Payload contents are never persisted; only their digest is retained.

Callers supply an Ed25519 key pair. The module never writes or exports private keys. Exported proofs contain public material and signed entries only. The approval, inference, and receipt adapters must be called only after their respective verification gates pass.

Verification checks sequence continuity, previous-hash linkage, payload hash format, canonical entry hash, and signature. Portable proofs can be independently checked without access to the WAL. CI includes 10,000-entry, tamper, determinism, restart, adapter, P95, and secret non-persistence coverage.
