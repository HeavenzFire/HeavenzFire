# W6-10 — Hybrid Identity Interoperability

**Status:** implementation candidate; branch-only. This package supplements `src/identity`; it does not replace the existing Agent 37 keyring.

## Implemented in this branch
- DID Core `did:key` encoding/resolution for Ed25519 public keys (multicodec `ed01`).
- WebAuthn assertion verifier for already-enrolled credentials: client-data type/origin/challenge, RP ID hash, UP/UV flags, signature and authenticator counter checks. Challenges are one-time and expire in the in-memory store.
- Hybrid signature orchestration requiring both Ed25519-classic and an injected ML-DSA-65 provider. Missing PQ provider fails closed; no classical-only fallback.
- Encrypted portable-memory envelope using scrypt + AES-256-GCM, authenticated identity binding, bounded import and digest verification.

## Explicit security boundaries
- This module does not implement WebAuthn attestation/registration ceremony or CBOR/COSE credential enrollment. A trusted registration verifier must validate attestation policy and provide the credential public key. The assertion verifier must be called with a credential record persisted by the relying party.
- The challenge store is process-local and prunes expired entries. Production deployment must inject a durable atomic consume-once store shared by all verifier instances; otherwise multi-process replay protection is not provided.
- The DID method here is did:key for Ed25519 only. It is not a DID resolver network, DID:web implementation, VC issuer, status-list service or universal identity interoperability claim.
- ML-DSA-65 is an injected cryptographic provider contract, not implemented by this package. Production must use a validated implementation conforming to FIPS 204 and publish provider/version/key-format test vectors. This branch does not claim PQ security until such a provider is installed and independently tested.
- Portable memory export now requires a signer and attaches a signature over the envelope metadata and ciphertext. `createKeyringMemorySigner()` binds that digest to an Agent 37 `portable-memory` attestation; `createKeyringMemoryVerifier()` verifies it against a pinned public manifest. Import rejects unsigned or modified bundles before decryption. Never trust a self-asserted signer identity.
- Passkeys authenticate a relying-party credential; they do not automatically become DID keys or authorize memory decryption.
- No telemetry, network calls, cloud escrow, phone-home, or third-party identity service is used.

## Test
From repository root: `node --test src/identity-hybrid/index.test.cjs`.
The tests exercise DID round-trip, WebAuthn assertion validation/replay, hybrid dual-verification contract, and encrypted memory import/tamper boundary. A mocked PQ provider tests orchestration only; it is not a cryptographic ML-DSA test.

## Integration gates before production
1. Add independently reviewed WebAuthn registration/attestation and durable challenge-store adapters.
2. Bind portable-memory digest to a signed Agent 37 attestation and add authenticated export/import tests.
3. Integrate a validated FIPS 204 ML-DSA-65 provider and known-answer vectors; retain classical+PQ verification as an AND condition during migration.
4. Add OS secure-store/TPM adapters, multi-device key rotation/revocation propagation and rollback-resistant recovery checkpointing.
5. Run the full repository test suite, security review, and recovery drills on supported Windows/Linux targets.
