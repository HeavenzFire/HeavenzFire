# W5-7 — Sovereign Identity & Authentication

Status: architecture + contract baseline; implementation and runtime verification remain pending.
Owner: W5-7
Repository: HeavenzFire/HeavenzFire
Branch: worker/w5-7-sovereign-identity-auth-20261214
Merge policy: branch-only. No changes to main. GPT prepares; Muse independently verifies; Zach approves.

## 1. Design invariants

1. Local-first: identity material is held by the user on their device or explicitly selected hardware. A HeavenzFire service must not become a silent identity escrow.
2. No password database as the primary authenticator. WebAuthn/passkeys are the preferred interactive login factor.
3. No biometric collection: the authenticator performs local user verification; the relying party receives protocol results, not fingerprint/face templates.
4. No mandatory cloud, blockchain, advertising identifier, analytics, telemetry, or third-party identity provider.
5. Explicit consent for credential issuance, disclosure, recovery, key rotation, and device enrollment.
6. Fail closed for invalid, expired, revoked, wrong-origin, wrong-RP-ID, replayed, or policy-denied proofs. An unavailable optional capability returns ABSTAIN, never implicit ALLOW.
7. Cryptographic agility: algorithm identifiers and key versions are explicit; migration does not silently downgrade.
8. Evidence is tamper-evident and minimizes personal data. Never put raw credentials, private keys, recovery secrets, access tokens, or unnecessary identity claims in the event ledger.

## 2. Component boundaries

- Identity Core: subject identifiers, credential registry, key metadata, lifecycle state, policy decisions.
- WebAuthn Relying Party adapter: registration ceremony, assertion ceremony, challenge issuance/consumption, origin and RP-ID validation, signature counter/backup-state handling as supported by authenticator metadata.
- DID adapter: DID creation/import, DID document resolution, verification-method rotation and deactivation. DID methods are pluggable; do not assume all methods are equally decentralized or private.
- Verifiable Credential adapter: W3C VC Data Model 2.0 issuer/holder/verifier roles, explicit issuer trust policy, selective disclosure only where the selected securing format supports it.
- Key custody: OS secure storage / hardware authenticator / TPM / Secure Enclave / external hardware key adapters; encrypted portable backup as an opt-in recovery path.
- Recovery coordinator: threshold or multi-channel recovery policy, delayed high-risk recovery, notifications, old-key revocation, and recovery audit events.
- Crypto provider: classical and post-quantum algorithm adapters, versioned envelopes, test vectors and downgrade controls.
- Authorization gateway: maps verified authentication and credential claims to scoped capabilities. Authentication alone never implies authorization.

## 3. WebAuthn / passkeys

Use the W3C Web Authentication Level 3 Recommendation as the protocol baseline.

Registration:
1. Create a cryptographically random, single-use challenge with short expiry.
2. Bind ceremony to exact RP ID, expected origin, user handle, and allowed algorithms.
3. Prefer discoverable credentials (passkeys); request user verification for sensitive actions.
4. Validate clientDataJSON type/challenge/origin, authenticatorData RP-ID hash and flags, attestation policy (if used), and credential public key.
5. Store credential ID, public key, user handle, transports/backup metadata where available, creation time, last-used time, status, and algorithm. Never store authenticator private keys.

Authentication:
1. Issue a single-use challenge, bound to the session and RP ID.
2. Verify origin, challenge, RP-ID hash, user-presence/user-verification flags, and signature over authenticator data plus client data hash.
3. Atomically consume the challenge to prevent replay/race reuse.
4. Update last-used metadata and apply risk policy to backup-eligible/synced credentials without assuming sync means compromise.
5. Require step-up user verification or an independent approval for recovery, key export, credential deletion, or privileged account changes.

Avoid blanket rejection solely on signature-counter behavior: synced passkeys and authenticators differ. Treat counters as a risk signal, not universal proof of cloning.

## 4. DID and verifiable credentials

- Support DID Core-compatible method adapters; begin with did:key for portable key-bound identifiers and did:web only when the operator accepts domain/DNS and hosting dependencies. Do not invent a proprietary DID method.
- Keep authentication DID separate from public profile identity. Prefer pairwise or purpose-specific identifiers where practical to reduce cross-service correlation.
- Resolve and validate DID documents with bounded fetches, caching rules, content-type/size limits, method-specific verification, and explicit trust policy. No ambient network fetches from arbitrary credential URLs.
- Implement VC Data Model 2.0 as a data model, not as a blanket trust assertion. Validate issuer, proof format, validity period, credential status, schema/context integrity, audience and presentation challenge.
- A valid signature proves control/integrity under a key; it does not prove that a claim is true or that the issuer is trusted.
- Do not require a blockchain. Registry and revocation/status mechanisms must be pluggable and privacy-reviewed.

## 5. Key custody, lifecycle and recovery

Key classes:
- Authentication key: generated and retained by authenticator; relying party stores only public credential material.
- DID signing key: non-exportable hardware key by default; encrypted export only with explicit user action.
- Data-encryption key: envelope-encrypted under a device/user wrapping key; rotate independently from signing keys.
- Recovery root: high-entropy, user-held secret or threshold shares; never emailed or stored server-side in plaintext.

Lifecycle states: pending -> active -> suspended -> compromised -> revoked -> archived.
Operations: enroll, attest (optional), rotate, revoke, recover, export, import, deactivate.
Every privileged lifecycle operation requires reauthentication, explicit confirmation, idempotency key, and signed audit evidence.
Recovery:
- Offer at least two user-selected recovery paths where feasible: another enrolled authenticator, offline recovery kit, or threshold trusted contacts/devices.
- Recovery must not bypass the user's own security policy. Use a cooling-off period for high-risk recovery, notify existing channels, and allow cancellation.
- Recovery rebinds new keys; it does not resurrect or copy an old private key.
- Revocation of lost/compromised credentials is immediate and must invalidate outstanding sessions/tokens.
- Document the catastrophic-loss case honestly: if all authenticators and recovery material are lost, a fully sovereign non-custodial design may have no recovery path.

## 6. Post-quantum readiness

NIST finalized FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), and FIPS 205 (SLH-DSA) in August 2024. Treat these as available standards, not proof that every browser, authenticator, DID method, VC proof suite, or HSM supports them.

- Define a CryptoProvider interface with algorithm ID, key format version, sign/verify, encapsulate/decapsulate, and capability negotiation.
- Inventory all cryptographic dependencies and persisted artifacts; tag every signature/envelope with algorithm and key version.
- Use ML-KEM for key establishment/envelope wrapping where supported; use ML-DSA or SLH-DSA for PQ signatures after independent implementation and interoperability review.
- Hybrid transition may combine classical and PQ mechanisms, but must define transcript binding, downgrade resistance, failure semantics, and canonical serialization. Never improvise a hybrid construction.
- WebAuthn authenticators and browser APIs may not yet expose PQ credential algorithms. Keep WebAuthn for interactive authentication and use a separate PQ-capable signing layer where needed; do not claim passkeys are quantum-resistant.
- Maintain test vectors, algorithm allowlists, key rotation, and a migration plan. Do not enable experimental algorithms in production by default.

## 7. Authorization contract

Policy inputs: authenticated subject, credential assurance, requested action, resource, audience, origin, session age, device/key status, explicit consent, and risk signals.

Decision:
- DENY (-1): any mandatory check fails, credential revoked, proof invalid, wrong origin/audience, expired challenge, or explicit deny.
- ABSTAIN (0): required evidence unavailable, resolver offline, unknown algorithm, unsupported assurance, or policy ambiguity.
- ALLOW (+1): every mandatory check passes and the requested capability is explicitly granted.

No broad "logged-in means trusted" rule. Use least privilege, short-lived audience-bound tokens, rotation, revocation and replay protection.

## 8. Event contract: heavenzfire.event.v1

Use the shared event envelope if present; this module's event payloads must be versioned and privacy-minimized. Suggested event types:
- identity.subject.created
- identity.passkey.registered / identity.passkey.used / identity.passkey.revoked
- identity.did.created / identity.did.key.rotated / identity.did.deactivated
- identity.vc.issued / identity.vc.presented / identity.vc.revoked
- identity.key.rotated / identity.key.compromised / identity.key.recovered
- identity.authn.succeeded / identity.authn.failed
- identity.authz.decision
Required metadata: event_id, schema_version, occurred_at, actor pseudonymous subject reference, correlation_id, outcome, policy_version, key_id/key_version where relevant, evidence_digest, previous_event_digest.
Never include passwords, passkey private material, biometric data, recovery codes, raw VC contents, full tokens, or unnecessary PII. Keep detailed sensitive payloads encrypted locally and reference only their digest.

## 9. Compliance and licensing reality (United States baseline)

This is an architecture assessment, not a legal opinion or a certification.
- WebAuthn, DID and VC standards do not by themselves grant permission to issue government identity documents, perform regulated identity proofing, or claim government/FIPS certification.
- If used only for local account authentication, no standalone federal identity-provider license is created merely by implementing passkeys. The business activity and customer sector determine additional obligations.
- Identity proofing, biometric processing, employee screening, financial onboarding, healthcare access, education records, and government contracting can trigger separate federal/state/sector rules and contractual requirements. Avoid collecting biometrics; if any are introduced, obtain jurisdiction-specific privacy review first.
- If identity services are offered to financial institutions or used for KYC/AML, the regulated institution retains its duties; a vendor may acquire contractual, security, privacy, and potentially regulatory obligations depending on its actual role. Do not market this module as a KYC/AML substitute.
- Texas privacy and breach-notification requirements, other states' comprehensive privacy laws, FTC Act prohibitions on deceptive/unfair practices, and applicable data-security/retention duties must be assessed against actual collection, processing, and business model.
- Minimize data, publish retention/deletion rules, provide export/deletion, document subprocessors (ideally none), and perform threat modeling/security testing before deployment.
- Cryptographic library licenses must be checked individually; standards are not software licenses. Pin dependencies, preserve notices/SBOM, review transitive licenses, and verify patent/implementation terms. Prefer permissive, maintained implementations with independent review.

## 10. Threat model and controls

| Threat | Required control |
|---|---|
| Phishing / origin confusion | WebAuthn RP-ID + exact origin validation |
| Challenge replay | CSPRNG challenge, expiry, atomic single-use consume |
| Credential theft | Authenticator-held private key, step-up, revoke |
| Device loss | User-controlled recovery kit / alternate authenticator |
| Malicious recovery | Delay, notifications, reauthentication, cancellation |
| DID key compromise | Rotate verification methods, deactivate old key, invalidate sessions |
| VC issuer spoofing | Explicit issuer trust registry and proof verification |
| Resolver SSRF / malicious contexts | Allowlist, URL policy, pinned contexts, bounded fetch |
| PQ downgrade | Algorithm allowlist, transcript binding, versioned envelopes |
| Ledger privacy leak | Pseudonymous references, digests only, no secrets/VC payloads |
| Insider privilege escalation | Least privilege, dual control for high-risk admin, signed evidence |

## 11. Acceptance tests (must be executed before claiming completion)

WebAuthn: valid registration/assertion; wrong origin; wrong RP ID; wrong challenge; expired challenge; replayed challenge; missing UP/UV; bad signature; revoked credential; concurrent challenge consumption.
DID/VC: valid resolution; unknown method; tampered DID document; rotated/deactivated key; invalid issuer; expired credential; invalid status; wrong audience/challenge; context tampering; untrusted issuer.
Custody/recovery: encrypted export/import round trip; wrong passphrase; corrupted backup; lost-device revocation; recovery cooling-off; recovery cancellation; old-key invalidation; no-secret logging.
PQC: known-answer vectors for selected FIPS implementations; algorithm negotiation; downgrade attempt; key-version migration; classical/PQ mismatch; serialization tamper; interoperability across independent implementations.
Authorization/ledger: DENY/ABSTAIN/ALLOW truth table; least-privilege scope; token expiry/revocation; event schema validation; signature/digest tamper detection; PII/secret redaction.
Operational: offline mode; no telemetry/egress; dependency/license scan; reproducible test command; security review.


## 13. Normative and primary references

- W3C Web Authentication Level 3 Recommendation (25 August 2026): https://www.w3.org/TR/webauthn-3/
- W3C Decentralized Identifiers (DID) Core: https://www.w3.org/TR/did-core/
- W3C Verifiable Credentials Data Model 2.0 Recommendation (15 May 2025): https://www.w3.org/TR/vc-data-model/
- W3C Verifiable Credential Data Integrity 1.0 Recommendation: https://www.w3.org/TR/vc-data-integrity/
- NIST FIPS 203 (ML-KEM): https://csrc.nist.gov/pubs/fips/203/final
- NIST FIPS 204 (ML-DSA): https://csrc.nist.gov/pubs/fips/204/final
- NIST FIPS 205 (SLH-DSA): https://csrc.nist.gov/pubs/fips/205/final
- NIST IR 8547, Transition to Post-Quantum Cryptography Standards (October 2026): https://csrc.nist.gov/pubs/ir/8547/final

Standards define technical formats and algorithms; they do not certify this implementation or establish that a credential issuer is legally authorized. Re-check current revisions, errata, jurisdictional requirements, and cryptographic module validation before production.

## 14. Implemented branch integration

- `src/identity/webauthn-service.mjs`: relying-party ceremony service using `@simplewebauthn/server` pinned to 14.2.0. It generates registration/authentication options, validates responses through the library against the exact expected origin, RP ID and one-time challenge, requires user verification, updates counters, and supports credential revocation.
- `src/identity/webauthn-client.mjs`: browser adapter using `@simplewebauthn/browser` pinned to 14.2.0. It invokes `startRegistration({ optionsJSON })` and `startAuthentication({ optionsJSON })`; requests are same-origin, no-store and cookie-scoped, with a host-provided CSRF token.
- `src/identity/webauthn-routes.mjs`: framework-neutral handlers for registration, authentication and revocation. The host must provide authenticated-session lookup, login-subject resolution, CSRF verification and exact expected Origin. Browser-supplied subject IDs are not trusted for privileged registration or revocation.
- Encrypted custody: credential public keys, counters, transports, metadata and pending challenges are stored in an AES-256-GCM vault with a scrypt-derived key (N=32768, r=8, p=1). File writes use temporary files, fsync and atomic rename; mode 0600 is applied where supported. Authenticator private keys never enter the server.
- Ledger: successful passkey registration, authentication and revocation create pseudonymous `heavenzfire.event.v1` payloads. The existing Ed25519 keyring signs them using durable `heavenzfire.signed-event.v1` attestations. They are appended to the existing `UnifiedField/FieldCore/evidence-ledger.cjs` SHA-256 previous-hash chain. Signed events remain verifiable after key rotation while the signing key is not revoked. Revoking a signing key intentionally makes its prior attestations untrusted.
- Authorization: the ternary policy independently checks origin and audience and abstains when mandatory evidence is absent.

## 15. Measured verification

GitHub Actions run **#25**, ID `49401520134`, completed successfully on code commit `0386ae67273e722cf56322a1562396bd49fb830e`:

| Suite | Passed | Failed |
|---|---:|---:|
| Ternary authorization | 7 | 0 |
| Keyring + WebAuthn service/client/routes | 30 | 0 |
| Existing evidence-ledger regression | 4 | 0 |
| **Total** | **41** | **0** |

The successful run includes a real invocation of the pinned SimpleWebAuthn registration-options generator and rejection of a malformed attestation. Most service-boundary tests use deterministic injected responses. This is not a physical authenticator/browser end-to-end test and does not establish FIDO certification. The final documentation-only update follows the tested code commit; no implementation code changed after that successful run.

## 16. Remaining deployment and security gates

- The host application has not yet mounted these handlers or wired its real session authentication, login lookup, CSRF implementation and rate limiting.
- Vault and service operations are serialized within one service instance. Multi-process/multi-host shared-vault operation is not supported; use one process per vault or add a reviewed transactional store/lock before scaling.
- Vault persistence and ledger append are separate files, not a cross-file atomic transaction. Operators must reconcile a crash between those writes.
- Hardware-backed server key custody (TPM, Secure Enclave or HSM adapter) is not implemented. The user's authenticator retains its own private passkey key.
- DID method resolution, W3C VC issuance/presentation, and post-quantum key/signature providers are not integrated by this branch. The identity signing keyring remains Ed25519; do not describe this implementation as post-quantum secure.
- No real user data, production credentials, or external identity provider was used in CI.

This is a tested implementation slice, not a production identity-provider release. Muse's independent security review and Zach's approval remain mandatory. No merge to `main` is authorized by this work.
