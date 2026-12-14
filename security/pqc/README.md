# W6-3 — Post-quantum cryptography

Status: concrete provider adapters and PeerLink hybrid transport/identity integration committed. Production certification and NIST ACVP KAT completion remain open.

## Standards profile

- KEM: NIST FIPS 203 ML-KEM-768.
- PQ signatures: NIST FIPS 204 ML-DSA-65.
- Classical transition components: X25519 and Ed25519.
- Symmetric protection: AES-256-GCM with unique 96-bit nonces per key; HKDF-SHA-384.
- Python provider pin: \`cryptography==48.0.1\`.
- PeerLink native provider: Node.js 24 + OpenSSL 3.5, using native ML-DSA-65 and TLS 1.3 X25519MLKEM768.

**Provider assurance boundary:** the package is pinned and concrete operations are tested, but this work does not establish an independent security audit or FIPS 140 validation for the PQ algorithms. OpenSSL FIPS-module certification must not be represented as approval of ML-KEM/ML-DSA unless the exact algorithm, module version, configuration and certificate scope say so.

## Hybrid key establishment

The Python reference profile combines X25519 and ML-KEM-768 using HKDF-SHA-384, with length-delimited inputs and transcript-bound context. Both components are mandatory; either component failure aborts. A strict versioned envelope parser rejects unknown profiles, malformed lengths, truncation and trailing bytes.

PeerLink remote TLS uses TLS 1.3 with the single required group \`X25519MLKEM768\`. The server and client refuse remote hybrid mode when the runtime cannot construct that group. Loopback HTTP is explicitly development-only and unencrypted.

## Hybrid signatures and PeerLink identity

The Python provider exposes ML-DSA-65 and Ed25519 signing adapters. Hybrid application signatures require both signatures to verify.

PeerLink adds ML-DSA-65 proof-of-possession at remote peer enrollment:
- The agent signs a domain-separated canonical transcript containing protocol version, peer ID, nonce and sorted capabilities.
- The hub verifies against an out-of-band, pre-provisioned peer trust registry.
- A bearer token alone cannot enroll an untrusted ML-DSA key.
- Hybrid-required hubs refuse to start without a non-empty trust registry and reject missing, altered or untrusted signatures.
- TLS certificate authentication itself remains classical; the separate ML-DSA enrollment proof is not a claim of PQ X.509.

See \`UnifiedField/PeerLink/PQC-TLS.md\` for configuration.

## Key management

- Separate KEM, signing, device identity, recovery and data-encryption keys.
- Keep root signing keys offline; provision only narrowly scoped peer identities to online nodes.
- PeerLink ML-DSA private keys are encrypted PKCS8 PEM; passphrases are loaded from a local secret store.
- The key generator refuses overwrites and never prints private material.
- The hub trust registry contains public keys only and is provisioned out-of-band.
- No private key, seed, shared secret, plaintext credential or raw sensitive payload in logs or telemetry.
- Inventory key ID, algorithm/profile, owner, purpose, status, rotation deadline and revocation reason; never inventory secret material.
- Rotate on schedule and immediately on suspected compromise. Propagate revocations to offline nodes through signed, monotonic bundles.
- Backups are encrypted, integrity-checked, access-controlled and restore-tested.

## Migration

1. Inventory RSA, finite-field DH, ECDH, ECDSA, EdDSA, TLS and embedded-certificate usage.
2. Classify by data lifetime, exposure and confidentiality impact; prioritize harvest-now/decrypt-later data.
3. Introduce versioned envelopes and algorithm identifiers before PQ rollout.
4. Deploy PQ-capable readers first, then dual-format writers with strict allowlists.
5. Enable hybrid TLS and ML-DSA peer enrollment for compatible nodes; measure interoperability and payload/latency impact.
6. Rotate long-lived keys, re-encrypt data where required, and retire classical-only modes under a dated policy.
7. Disable downgrade by default; exceptions must be explicit, time-bounded, audited and owner-approved.

## Measured verification on ZDH

Runtime: Windows 11, Node 24.22.1 / OpenSSL 3.5.9, Python 3.12.3, \`cryptography==48.0.1\`.

- Python provider, hybrid and envelope suite: 15/15 passed.
- PeerLink Node suite: 25/25 passed.
- Real ML-KEM-768 encapsulation/decapsulation: passed.
- Real ML-DSA-65 sign/verify and tamper rejection: passed.
- Real X25519 + ML-KEM-768 hybrid shared-secret agreement: passed.
- Real ML-DSA-65 + Ed25519 dual-signature verification: passed.
- Real TLS handshake: negotiated TLS 1.3 group \`X25519MLKEM768\`.
- Real HTTPS peer registration: ML-DSA-65 trust-registry proof accepted; HTTP 200 and scoped session issued.
- Envelope malformed-input fuzz sample: 256 randomized byte strings rejected; negative and truncation tests passed.

These are implementation and integration tests, not NIST ACVP KATs or a formal security certification.

## Remaining acceptance gates

- NIST ACVP KAT fixtures are not yet checked in; KAT status remains BLOCKED (see \`ACVP-KAT.md\`).
- Independent cryptographic review, key rotation/revocation integration, offline recovery, hardware custody and platform-specific hardening remain required before production.
