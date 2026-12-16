# Ed25519 coordinator identity — design only

**Status:** design proposal; no Ed25519 implementation, key generation, public-key registry, or production identity claim.
**Repository:** HeavenzFire/HeavenzFire
**Branch:** independence/packet-clock-ledger-20261216
**Current authentication:** symmetric HMAC-SHA256 coordinator proof, as implemented in `independence/protocol.py`.

## 1. Why this is the next step

The current branch already includes a coordinator-only commit enforcement test (`test_only_coordinator_can_commit`): an append attempt with `actor_id="worker-a"` raises `AuthorizationError` and leaves the ledger empty. Repeating that test is not the next missing layer.

HMAC proves that a party possessing the shared coordinator secret produced the proof. It does not provide asymmetric verification: every verifier holding the HMAC secret can also forge coordinator proofs. The next design step is therefore an Ed25519 public-key signature contract, not a custom cryptographic implementation.

## 2. Threat model and guarantees

Ed25519 should provide:
- Public verification without distributing coordinator private keys to verifiers.
- Signature binding to the exact canonical packet digest, coordinator ID, key ID, message ID, idempotency key, issued/expiry times, nonce, schema version, and domain.
- Replay resistance through a durable, uniqueness-constrained nonce record consumed atomically with ledger append.
- Key rotation and historical verification through retained public-key records.
- Explicit separation between cryptographic identity, capability authorization, policy evaluation, and Zach's human approval.

Ed25519 does **not** by itself provide:
- Proof that the human or organization behind a coordinator ID is legitimate.
- Authorization to perform a specific action.
- Protection after private-key compromise.
- Consensus, Byzantine fault tolerance, or multi-party approval.
- Absolute non-repudiation independent of key custody, timestamp trust, and governance.

## 3. Proposed signature envelope

Version the envelope separately from HMAC v1. Suggested fields:
- `domain`: `heavenzfire.coordinator-signature.v2`
- `algorithm`: `Ed25519`
- `coordinator_id`
- `key_id`
- `message_id`
- `idempotency_key`
- `packet_sha256`
- `issued_at`, `expires_at`
- `nonce`
- `signature_base64url`

The signed bytes must be deterministic and domain-separated. The canonical body includes every field except the signature itself. The packet digest must be recomputed from the exact canonical packet bytes at verification time; never trust a caller-supplied digest. Reject unknown fields, unknown versions, invalid encodings, duplicate keys, invalid time windows, and malformed signatures.

The existing canonical JSON contract can be retained only if the canonicalization rules are explicitly frozen and tested across implementations. Otherwise, choose a standard canonical encoding before implementation. Do not invent a bespoke serializer or cryptographic primitive.

## 4. Public-key registry

A separately governed registry record should contain:
- coordinator ID and key ID;
- algorithm and public-key bytes;
- SHA-256 public-key fingerprint;
- activation and retirement timestamps;
- status: pending, active, retired, revoked;
- permitted signing purpose / protocol version;
- issuer and approval evidence references;
- registry version and append-only change history.

The registry must reject coordinator/key-ID rebinding, duplicate fingerprints where policy forbids them, and unapproved key replacement. A signature proves possession of a registered private key; registry governance binds that key to the coordinator identity.

## 5. Private-key custody and rotation

- Generate private keys with a vetted OS/hardware-backed cryptographic facility.
- Keep private key material outside the repository, SQLite ledger, packets, logs, test artifacts, and process arguments.
- Prefer TPM, OS key store, hardware security module, or an approved local secure enclave where available.
- Define recovery and compromise response before production use; never silently export private keys.
- Rotate by registering a new key ID and public key, proving control through a separately authorized enrollment process, then activating it with an explicit overlap window.
- Retain retired/revoked public keys for historical verification. Revocation blocks signatures issued at or after the revocation time; it must not erase the historical record.

## 6. Verification and atomic commit order

1. Parse the strict versioned envelope.
2. Resolve coordinator ID + key ID in the trusted public-key registry.
3. Recompute packet SHA-256 from canonical packet bytes.
4. Verify the Ed25519 signature over the domain-separated canonical envelope.
5. Check key status and validity interval, coordinator binding, proof TTL, clock skew, and message/idempotency binding.
6. Begin SQLite `BEGIN IMMEDIATE`.
7. Re-check message/idempotency uniqueness and nonce uniqueness inside the transaction.
8. Insert the ledger entry, signed proof, and consumed nonce in the same transaction.
9. Commit. Any failure rolls back all three records.

A process-local nonce cache is insufficient. The existing durable SQLite nonce uniqueness/transaction boundary must remain the anti-replay authority.

## 7. Authorization remains separate

- Ed25519 authenticates the coordinator key; it does not grant arbitrary capabilities.
- A signed coordinator proof must still pass the capability/policy evaluator for the exact action and side-effect class.
- Worker identities must not be able to supply a coordinator signature or set `actor_id` to a coordinator value and bypass the verifier.
- Zach's approval remains a separate, explicit human gate for release or high-impact actions.
- A future multi-coordinator quorum requires a separate protocol and threat model; do not treat multiple Ed25519 signatures as consensus by themselves.

## 8. Backward compatibility

- Preserve legacy v1 entries as hash-chain-verifiable but unauthenticated.
- Preserve HMAC v1 verification for historical entries while policy permits it.
- Introduce a versioned Ed25519 proof type and registry; do not reinterpret HMAC bytes as Ed25519 signatures.
- New commits should use only the currently approved proof version after a separately authorized cutover.
- Mixed-version verification must report authentication status per entry and fail closed for operations requiring authenticated coordinator identity.

## 9. Required tests before implementation acceptance

- Valid signature; wrong public key; wrong coordinator/key binding.
- Packet byte/payload tampering; message ID and idempotency-key substitution.
- Domain and schema version substitution.
- Expired, future-issued, overlong-TTL and clock-skew boundaries.
- Nonce replay, concurrent duplicate nonce, and crash/rollback atomicity.
- Key activation, rotation overlap, retirement, revocation and historical verification.
- Unknown/rebound key IDs, malformed base64url, wrong signature length, and malformed registry records.
- Non-coordinator actor rejection even with a valid coordinator proof.
- Unauthorized capability/action rejected despite a valid signature.
- Legacy HMAC/v1 and unauthenticated v1 history remain correctly classified.
- Independent cross-implementation test vectors and an external cryptographic review.

## 10. Implementation decision gate

Do not implement Ed25519 until:
1. The canonical serialization standard is frozen.
2. A vetted, maintained crypto library and pinned version are selected (Python standard library does not provide Ed25519).
3. Key enrollment, custody, rotation, revocation, recovery, and registry governance are defined.
4. The threat model and compatibility plan are independently reviewed.
5. A separate implementation branch is authorized and its exact dependency/SBOM impact is reviewed.

**Current honest boundary:** HMAC-SHA256 is implemented and the coordinator-only append test exists. Ed25519 is design-only. No asymmetric signature, public-key identity, non-repudiation, production key custody, or distributed consensus is implemented or claimed.
## Coordinator enforcement hardening result — 2026-12-16

- Added `test_worker_key_cannot_spoof_coordinator_actor_id`: a valid HMAC signed by a key registered to `worker-a` is rejected even when the caller supplies `actor_id="coordinator-1"`; ledger remains empty.
- The pre-existing inverse test still rejects a worker actor assertion when presented with a coordinator proof.
- Exact tested head `55cca93f206f46f732628b5dcff9d4e46f18901d`; CI run [49908103148](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49908103148): **32 tests passed, 0 failed**.
- This verifies local key-to-coordinator binding in the HMAC keyring. It does not prevent a process holding the coordinator's shared secret from forging proofs; no asymmetric Ed25519 implementation or key custody system exists.