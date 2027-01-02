# Agent 37 — Local Identity & Keyring

**Status:** reference implementation for review; not hardware-backed or production-certified.

## Security model
- Node.js built-in Ed25519 and SHA-256; no custom cryptographic primitives or runtime dependencies.
- Private keys are encrypted at rest with AES-256-GCM. A user-supplied passphrase is stretched with scrypt (N=32768, r=8, p=1); it is never persisted.
- HMAC-SHA-256 protects keyring state integrity; AEAD additional authenticated data binds each private-key envelope to its keyring and key ID.
- Attestations bind canonical payload digests, identity, key ID, purpose, a unique 192-bit nonce, issue time and expiry. A separate public-only verifier accepts an exported public manifest; it does not need private-key access. The caller must pin or otherwise authenticate that manifest through an independent trust channel.
- Rotation records old-key and new-key signatures over one transition statement. Retired keys are rejected for attestations: self-reported timestamps can be backdated, so historical acceptance requires an independently trusted timestamp/inclusion proof (not implemented here).
- Revocation is terminal through this API and invalidates attestations immediately. A dual-signature transition verifier validates the old/new key continuity proof.
- Recovery requires a configurable guardian quorum (up to 16 configured public keys); successful recovery revokes all previous keys and installs a new identity generation.

## Use
    const { IdentityKeyring } = require('./src/identity');
    const ring = IdentityKeyring.create('./private/agent-37.keyring.json',
      process.env.HF_IDENTITY_PASSPHRASE, { identityId: 'agent-37' });
    const signed = ring.sign({ taskId: 'task-123', outputSha256: '...' },
      { purpose: 'worker-result', ttlMs: 300000 });
    const verdict = ring.verify(signed, { expectedPurpose: 'worker-result' });
    ring.close();

Do not put passphrases in source control, shell history, logs, CI, or environment dumps. The environment variable above is illustrative; prefer an OS secret prompt or credential store.

## Recovery ceremony
1. Generate guardian Ed25519 key pairs in separate offline custody domains. Never store guardian private keys in this keyring.
2. Configure guardian public keys and a threshold at keyring creation.
3. On compromise, create a challenge with createRecoveryChallenge(newIdentityId, reason).
4. Each guardian independently reviews and signs the exact challenge bytes using createRecoveryApproval(statement, guardianPrivateKeyPem).
5. Submit distinct approvals to recover(statement, approvals). Insufficient quorum fails closed.
6. Re-enroll relying parties with the new public key and distribute revocation through an independently administered trust channel.

Guardian keys and an offline copy of the public trust configuration must survive host loss. This does not implement Shamir sharing, cloud escrow, or an automatic recovery backdoor.

## Limitations
- Single-writer only. Do not share one keyring file across concurrent processes, network filesystems, or hosts; no cross-process lock or distributed consensus is implemented. Nonces provide unique identifiers, not replay prevention: consumers must use a durable atomic replay store for one-time semantics.
- OS permissions differ. On Windows, ACLs—not POSIX mode bits—are the effective access control. Use an OS-protected directory.
- HMAC detects modification by an attacker without the passphrase; it cannot prevent whole-file rollback to an older valid copy. Anchor generation and revocation checkpoints outside the host.
- JavaScript cannot guarantee zeroization of immutable strings/runtime copies. close() clears the derived key buffer on a best-effort basis.
- Signatures prove key possession and byte integrity, not truth, process isolation, or reviewer independence.
- No TPM/HSM, secure boot, anti-rollback hardware counter, distributed revocation, durable multi-host replay store, or OS credential-store integration.
- Before production use: independent security review, platform permission tests, fault injection, backup/restore drills, and multi-process coordination.

## Tests
Run node --test src/identity/index.test.cjs from repository root. Coverage includes canonicalization abuse, encrypted-at-rest checks, passphrase/tamper failure, purpose binding, expiry, rotation, revocation, guardian quorum, recovery replay, audit tampering, close/reopen, and public-only verification.

Rotation certificates can be checked independently with verifyTransitionCertificate(certificate, oldPublicKey, newPublicKey); it verifies both Ed25519 signatures and the key-ID bindings. Retired-key attestations are intentionally not accepted without an independent timestamp proof.


## Hive dispatch authorization

`dispatch-authorization.cjs` provides a per-role authorizer that composes:
- an identity-specific, out-of-band SHA-256 pin for the canonical public manifest;
- a deployment-owned credential resolver;
- a deployment-owned current trust-manifest resolver;
- Ed25519 attestation verification with purpose `agent-hive-dispatch.v1`;
- exact payload binding to run ID, task ID, role ID, backend ID, model, approval ID, and goal digest;
- a durable, atomic one-time nonce claim.

The nonce store uses exclusive file creation (`O_EXCL`) on a local durable filesystem. A competing process cannot claim the same nonce. A crash after file creation but before record completion reserves the nonce and therefore fails closed. This is a single-host primitive, not a distributed database or a guarantee for network filesystems. Multi-host dispatch requires a transactional shared store with a unique constraint or compare-and-set primitive, tested under failover.

The trust resolver must fetch current manifests on each authorization decision or use a cache with an independently bounded freshness policy. The deployment's pin is an out-of-band trust anchor: a changed manifest is rejected until an authorized operator updates the configured digest. Revocation is effective only after the updated manifest is distributed and fetched. Do not derive trust pins from the manifest being verified.

Example wiring:

    const { createAtomicNonceStore, createIdentityDispatchAuthorizer } =
      require('./src/identity/dispatch-authorization');
    const nonceStore = createAtomicNonceStore({ directory: '/protected/hf-nonces' });
    const authorizeDispatch = createIdentityDispatchAuthorizer({
      trustPins: { 'worker-identity-1': '<out-of-band manifest SHA-256>' },
      resolveCredential: deploymentCredentialResolver,
      resolveTrust: deploymentTrustResolver,
      nonceStore
    });
    const hive = createAgentHive({
      ...trustedAdmissionConfiguration,
      requireIdentityAuthorization: true,
      authorizeDispatch,
      invokeRole
    });

The placeholder pin is configuration, not a secret. Do not store private keys or passphrases in repository configuration. Close the nonce store during orderly shutdown. The integration remains deployment-dependent until credential delivery, trust distribution, persistent storage durability, and multi-host semantics have been independently tested.


## Signed trust distribution

`trust-bundle.cjs` verifies root-signed trust bundles. A bundle binds a monotonically increasing generation, issue/expiry window, root-key fingerprint, and unique identity entries to one Ed25519 signature. Verification returns SHA-256 manifest pins only for active identities; revoked entries are deliberately omitted.

The verifier requires the caller to supply `minGeneration`. That checkpoint must come from a separately protected, durable anti-rollback anchor. Persisting the checkpoint beside the bundle on the same rollbackable filesystem is not sufficient. Trust bundle signing keys must remain offline or in separately controlled custody; never place the root private key in the repository, workflow variables, or worker runtime. Update the identity dispatch author's `trustPins` from a successfully verified bundle, and refresh/recreate the authorizer when a newer verified generation is activated.

This defines a signed distribution format, not a complete distribution service. Delivery, independent root-key enrollment, checkpoint durability, rotation of the root signing key, and multi-region propagation still require deployment implementation and adversarial recovery tests.


## Durable anti-rollback checkpoint contract

`trust-checkpoint.cjs` composes signed-bundle verification with a deployment-owned checkpoint store. The store must provide linearizable compare-and-set over both the accepted generation and the canonical bundle SHA-256 digest. The digest prevents a second, different root-signed bundle from reusing an already accepted generation. Concurrent writers re-read and re-verify after a failed compare-and-set; rollback, same-generation equivocation, unavailable storage, and contention fail closed.

The repository includes the interface and deterministic tests, not a production storage backend. The production adapter must use an independently administered transactional database or monotonic hardware-backed anchor, with access controls and backups that cannot be rolled back together with the delivered trust bundle. A local file, Actions variable, or state stored beside the bundle does not satisfy this contract. Recovery testing must prove behavior under concurrent updates, replica failover, backup restoration, and stale-region replay before enabling cloud dispatch.
