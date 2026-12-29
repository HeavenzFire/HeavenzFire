# HeavenzFire Spirit Runtime

Node.js CommonJS, Node built-ins only. No third-party runtime packages, paid APIs, provider credentials, or external model dependencies.

## Implemented contracts

- Dot: idempotent task identity, service ID, SHA-256 payload hash, validated PENDING -> LEASED -> RUNNING -> COMMITTED/FAILED state machine, lease expiry, attempt counter and terminal receipt hash. Expired leases may be reclaimed; duplicate IDs are ignored.
- PermanentInstance: durable named identity, service association, SHA-256 state-snapshot integrity hash, heartbeat and monotonic revision. Atomic temp-file replacement plus fsync; startup validates identity and snapshot hashes before restoring state. A separate-process restart test confirms exact state restoration; a tamper test confirms altered snapshots are rejected.
- ConsensusVote / ConsensusDecision: validated vote hashes, unique voter IDs, lexicographic voter ordering, weighted approval threshold >= 0.67 and at least three agreeing votes; equal support is resolved by smallest proposal hash. A failed quorum is NO_QUORUM, not an invented acceptance.
- InferenceReceipt: ledger stores one user-reported Gemini blueprint inference and this GPT implementation run. Token/cost values are unknown; the Gemini provider timestamp was not supplied, so the timestamp is explicitly the ledger-recorded time, not represented as the provider's original timestamp.
- GreenReceipt schema: accepts only real commit, run and test metadata; a receipt is created only after hosted CI completes.
- SpiritCapability: default catalog includes browser read/prepare/commit, file read/prepare, memory/context read/prepare, planning/reporting, specialist delegation, approvals and always-forbidden operations. Callers cannot downgrade a capability's permission tier.
- SpecialistContract: login, checkout, bot-challenge, file-operation and research contracts. These are typed delegation boundaries, not autonomous credential handlers or challenge bypasses.
- Integration: registry includes native ledger and permanent-instance storage as enabled, with browser, Cloudflare edge and Supabase bridge disabled until their adapters actually exist and are tested.
- Permission tiers: read, prepare, commit-with-approval and forbidden. Commit requires a valid, unexpired SHA-256 approval receipt; forbidden is always denied.

## Security and scope

Actual provider/browser connectors, secret custody and human approval UI are not included. Approval receipts currently use deterministic hashes for integrity, not asymmetric identity signatures; production key custody/signatures remain a gate. Permanent instance storage is single-process/local-file persistence, not distributed consensus or multi-writer transactional storage. DotQueue is an in-memory sequential reference executor, not a distributed durable queue. The 10k benchmark is an in-process software proxy, not distributed worker proof.

## Tests and benchmark

Run:
- node --test UnifiedField/NativeCore/native-core.test.cjs
- node --test UnifiedField/Consensus/consensus-engine.test.cjs
- node --test UnifiedField/SpiritRuntime/spirit-runtime.test.cjs
- node UnifiedField/SpiritRuntime/scale-proof.cjs 10000

Local validation receipts are in test-receipt.local.json and scale-proof.local.json. Hosted CI has not yet completed; no GreenReceipt is claimed.
