# W6-3 — Post-quantum cryptography

Status: implementation scaffold and design; not a validated cryptographic module.

## Standards profile

- KEM: NIST FIPS 203 ML-KEM-768 (default); ML-KEM-1024 only for an approved higher-assurance profile.
- PQ signatures: NIST FIPS 204 ML-DSA-65 (default); ML-DSA-87 for a separately reviewed higher-assurance profile.
- Classical transition pair: X25519 and Ed25519, retained only for explicit hybrid/interoperability profiles.
- Symmetric protection: AES-256-GCM with unique 96-bit nonces per key; HKDF-SHA-384 for derivation.
- Provider boundary: use a maintained, audited provider implementing the exact FIPS algorithms. Do not implement lattice arithmetic here. A provider's FIPS validation is a property of its exact module, build, configuration and operating environment; algorithm naming alone is not validation.

## Hybrid key establishment

For the X25519 + ML-KEM-768 profile:
1. Generate fresh ephemeral X25519 key material and ML-KEM-768 encapsulation material.
2. Exchange the X25519 public key and ML-KEM ciphertext/public encapsulation data in a versioned, authenticated envelope.
3. Derive both independent shared secrets.
4. Reject if either operation fails. Do not fall back to one component.
5. Combine using HKDF-SHA-384 with a protocol-specific salt and info containing protocol label, version, profile, roles, transcript hash, and both component identifiers. Inputs must be length-delimited and unambiguously encoded.
6. Bind the resulting key to the authenticated transcript and erase ephemeral private keys and intermediate secrets as soon as practical.

This is an application-level profile, not a claim of TLS interoperability. For TLS 1.3, use a maintained TLS implementation supporting the standardized X25519MLKEM768 group (RFC 10024), not this application adapter.

## Hybrid signatures

A hybrid identity signs the same canonical, domain-separated message with Ed25519 and ML-DSA-65. Verification requires both signatures to validate. Include algorithm IDs, key IDs, canonicalization version and context in the signed envelope. Reject unknown algorithms, duplicate fields, malformed encodings, and downgrade attempts. Do not concatenate signatures without an unambiguous versioned encoding.

## Key management

- Separate keys by purpose: KEM, signing, device identity, recovery, and data-encryption keys.
- Keep root signing keys offline. Online services receive only narrowly scoped delegated keys.
- Generate keys with the provider's approved CSPRNG; never derive long-lived private keys from passwords or machine identifiers.
- Store private keys in OS keystore/TPM/HSM where available; otherwise encrypted local storage with a user-controlled recovery secret and strict file permissions.
- No private key, seed, shared secret, plaintext credential, or raw sensitive payload in logs, crash dumps, telemetry, or support bundles.
- Inventory key ID, algorithm/profile, creation time, owner, purpose, status, rotation deadline and revocation reason; never inventory secret material.
- Rotate on schedule and immediately on suspected compromise. Revocation must propagate to offline nodes through signed, monotonic revocation bundles.
- Backups are encrypted, integrity-checked, access-controlled and restore-tested. Recovery requires quorum or an explicitly documented owner-controlled recovery process.

## Migration

1. Inventory every use of RSA, finite-field DH, ECDH, ECDSA, EdDSA, TLS and embedded certificates.
2. Classify by data lifetime, exposure, confidentiality impact and replacement constraints; prioritize harvest-now/decrypt-later data.
3. Add algorithm identifiers and versioned envelopes before introducing PQ keys.
4. Deploy PQ-capable readers first, then dual-format writers; maintain strict allowlists.
5. Enable hybrid key establishment and dual signatures for compatible peers; measure interoperability and payload/latency impact.
6. Rotate long-lived keys, re-encrypt data where required, and retire classical-only modes according to a dated policy.
7. Keep downgrade disabled by default; any temporary exception must be explicit, time-bounded, audited and owner-approved.

## Offline / online operation

Offline nodes use pre-provisioned trust roots, local key stores, signed policy bundles and queued revocation updates. Online nodes use the same envelope formats and trust rules. Network access is not required for local key generation, encryption, signing or verification. Time-dependent expiry checks must define behavior when trusted time is unavailable; never silently treat an unverifiable revocation state as valid for high-risk operations.

## Acceptance and security tests

- Known-answer tests against the selected provider's official FIPS vectors.
- Round-trip KEM encapsulation/decapsulation and signature sign/verify.
- Hybrid derivation changes if either component secret or transcript changes.
- Either component failure causes hard failure; no fallback.
- Dual signature verification rejects when either signature is absent, altered or from an untrusted key.
- Envelope parser rejects unknown versions, duplicate keys, oversized fields and non-canonical encodings.
- Key rotation, revocation, offline synchronization, backup and restore tests.
- Fuzz parsers and run dependency/SBOM and reproducible-build checks.

## Scope / caveats

This branch supplies the protocol contract and a provider-injected reference layer. It does not claim production readiness, FIPS 140 validation, independent cryptographic review, hardware key custody, or completed integration with PeerLink / UnifiedField. Those require provider selection, target-runtime tests and independent review.
