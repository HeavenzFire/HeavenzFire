# HeavenzFire Spirit Runtime

Node.js CommonJS, Node built-ins only. No third-party runtime packages, paid APIs, provider credentials, or external model dependencies.

## Implemented contracts

- Dot: idempotent task identity, service ID, SHA-256 payload hash, validated PENDING -> LEASED -> RUNNING -> COMMITTED/FAILED state machine, lease expiry, attempt counter and terminal receipt hash. A `DotQueue` can use an injected `TransactionalStore` or `storePath`; its enqueue and state transitions are serialized and durable when configured.
- PermanentInstance: durable named identity, service association, SHA-256 state-snapshot integrity hash, heartbeat and monotonic revision. `PermanentInstanceRegistry` uses a transactional store by default and keeps an atomically replaced compatibility snapshot.
- ConsensusVote / ConsensusDecision: validated vote hashes, unique voter IDs, lexicographic voter ordering, weighted approval threshold >= 0.67 and at least three agreeing votes; equal support is resolved by smallest proposal hash. A failed quorum is NO_QUORUM, not an invented acceptance.
- InferenceReceipt: six hash-verified receipts. Tokens and cost-equivalent values remain unknown unless provider-verified. Muse entries are explicitly identified as user-reported orchestration metadata, not independently verified model invocations.
- GreenReceipt schema: accepts only real commit, run and test metadata; a receipt is created only after hosted CI completes.
- SpiritCapability: default catalog includes browser read/prepare/commit, file read/prepare, memory/context read/prepare, planning/reporting, specialist delegation, approvals and always-forbidden operations. Callers cannot downgrade a capability's permission tier.
- SpecialistContract: login, checkout, bot-challenge, file-operation and research contracts. These are typed delegation boundaries, not autonomous credential handlers or challenge bypasses.
- Integration: registry includes native ledger and permanent-instance storage as enabled, with browser, Cloudflare edge and Supabase bridge disabled until their adapters actually exist and are tested.
- Permission tiers: read, prepare, commit-with-approval and forbidden. Commit requires an unexpired Ed25519 signature from a registered, non-revoked approver, bound to the exact capability, action and commit SHA. Private keys are generated at runtime/test time and are never stored in the repository.

## Transactional durable storage

`transactional-store.cjs` provides a checksummed write-ahead journal with prepare/commit records, monotonically increasing committed sequence numbers, idempotent transaction IDs, fsync before commit acknowledgment, atomic snapshot rename, directory fsync, and lockfile serialization with dead-owner detection and bounded acquisition timeout. Recovery replays only complete committed transactions, truncates a torn final record, and fails closed on complete-record or snapshot checksum corruption.

The same store can be injected into `DotQueue` and `IdentityRegistry` using `{ store }`, or configured independently with `{ storePath }`. Identity public keys and revocations are persisted; private signing keys are never stored. `PermanentInstanceRegistry` uses the transactional store by default. `InferenceLedger` imports and verifies the JSONL ledger, stores receipts idempotently in the WAL store, and atomically materializes the JSONL view.

The lockfile provides multi-process coordination on a single host and a local filesystem with exclusive-create and atomic-rename semantics. It is not a distributed lock service; do not place this store on an unverified network filesystem or treat it as cross-host consensus.

## Security and production gates

Actual provider/browser connectors, secure production key custody and human approval UI are not included. Ed25519 signing and verification are implemented, but private-key provisioning, hardware-backed custody, multi-operator enrollment and durable revocation distribution remain production gates. A DotQueue without an injected store remains an in-memory queue. The 10k benchmark is an in-process software proxy, not distributed worker proof.

## Tests and benchmark

Run:
- `node --test UnifiedField/NativeCore/native-core.test.cjs`
- `node --test UnifiedField/Consensus/consensus-engine.test.cjs`
- `node --test UnifiedField/SpiritRuntime/spirit-runtime.test.cjs`
- `node --test UnifiedField/SpiritRuntime/durable-storage.test.cjs`
- `node UnifiedField/SpiritRuntime/scale-proof.cjs 10000`

The durable-storage suite runs SIGKILL crash recovery at four fault points, concurrent multi-process writers, torn-write recovery, checksum corruption detection, and persistence integration checks. Hosted CI status must be verified separately; local test results are not a GreenReceipt.


## Additional governance and worker implementation (parallel PR #442)

- `slices-a-d.cjs` exports `PrincipalRegistry`, `ApprovalService`, `DotWorkerPool`, and AES-256-GCM/scrypt key-custody helpers. Principal events are replayed from WAL; the latest key ID and revocation state are checked before signature verification.
- `approval-cli.cjs` supports `request`, `approve`, `deny`, `expire`, `status`, and `audit`. Configure `HF_APPROVAL_STORE`, `HF_PRINCIPAL_STORE`, `HF_KEY_FILE`, and `HF_KEY_PASSPHRASE`. The passphrase is read from the environment, never a command-line argument.
- Run the A-D gates with `node --test UnifiedField/SpiritRuntime/slices-a-d.test.cjs`. The worker benchmark uses actual local child processes and the shared WAL; it is explicitly a single-host proxy, not proof of distributed 10k-agent production capacity.
- Software key encryption does not equal HSM custody. Validate Windows ACLs separately; POSIX file mode 0600 is tested on Unix-like runners.


## Signed key lifecycle and emergency revocation

`key-lifecycle.cjs` adds a WAL-backed Ed25519 key lifecycle with explicit ACTIVE, ROTATING, RETIRED and REVOKED states. A pinned authority public key verifies every lifecycle event; each event includes a monotonic sequence, previous-event hash, canonical event hash and Ed25519 signature. Replay fails closed on signature, sequence, hash-chain or state-transition tampering.

- Enroll an ACTIVE key, then schedule a future rotation. The staged replacement remains non-verifying until activation.
- At activation, the old and new keys both verify during the configured overlap window. `retireDue` records retirement; the old key is rejected as soon as its overlap expires, even if the retirement sweep has not yet run.
- `emergencyRevoke` commits a signed revocation event synchronously. Verifiers refresh from the shared local WAL before accepting a signature, so another local registry instance observes the revocation without waiting for a background poll.
- Rotation and revocation event hashes are also appended to the existing immutable signed audit ledger when an `auditLedger` adapter is supplied. The audit stream stores only the event digest and lifecycle metadata, not public-key payloads or private material.
- Private-key custody delegates to the existing scrypt + AES-256-GCM envelope helpers. The manager never persists private keys; keep encrypted custody files outside the repository and supply passphrases through a protected runtime channel.
- The manager is a single-host shared-WAL integration. It does not claim cross-host revocation propagation or HSM-grade custody.

Run the dedicated gate with `node --test UnifiedField/SpiritRuntime/key-lifecycle.test.cjs`. The hosted key-rotation workflow also runs Native Core, Consensus and Spirit Runtime regression suites plus a slice-scoped secret-pattern scan.
