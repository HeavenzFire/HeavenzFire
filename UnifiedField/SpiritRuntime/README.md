# HeavenzFire Spirit Runtime

Node.js CommonJS, Node built-ins only. No third-party runtime packages, paid APIs, provider credentials, or external model dependencies.

## Implemented contracts

- Dot: idempotent task identity, service ID, SHA-256 payload hash, validated PENDING -> LEASED -> RUNNING -> COMMITTED/FAILED state machine, lease expiry, attempt counter and terminal receipt hash. Expired leases may be reclaimed; duplicate IDs are ignored.
- PermanentInstance: durable named identity, service association, state snapshot, heartbeat and monotonic revision. Atomic temp-file replacement plus fsync; registry startup validates and restores snapshots.
- ConsensusVote / ConsensusDecision: validated vote hashes, unique voter IDs, lexicographic voter ordering, weighted approval threshold >= 0.67 and at least three agreeing votes; equal support is resolved by smallest proposal hash. A failed quorum is NO_QUORUM, not an invented acceptance.
- InferenceReceipt: ledger stores one user-reported Gemini blueprint inference and this GPT implementation run. Token/cost values are unknown; the Gemini provider timestamp was not supplied, so the timestamp is explicitly the ledger-recorded time, not represented as the provider's original timestamp.
- GreenReceipt schema: accepts only real commit, run and test metadata; a receipt is created only after hosted CI completes.
- SpiritCapability, SpecialistContract, Integration: owned registry for browser, files, memory/context, planning/reporting, specialist delegation and integration adapters. Permission tiers are read, prepare, commit-with-approval and forbidden. Commit requires a valid, unexpired SHA-256 approval receipt; forbidden is always denied.

## Security and scope

Login, checkout and bot-challenge entries are contracts, not autonomous credential handlers or challenge bypasses. Actual provider/browser connectors, secret custody and human approval UI are not included. Approval receipts currently use deterministic hashes for integrity, not asymmetric identity signatures; production key custody/signatures remain a gate. Permanent instance storage is single-process/local-file persistence, not distributed consensus or multi-writer transactional storage. DotQueue is an in-memory sequential reference executor, not a distributed durable queue.

## Tests and benchmark

Run:
- node --test UnifiedField/NativeCore/native-core.test.cjs
- node --test UnifiedField/Consensus/consensus-engine.test.cjs
- node --test UnifiedField/SpiritRuntime/spirit-runtime.test.cjs
- node UnifiedField/SpiritRuntime/scale-proof.cjs 10000

The 10k benchmark is an in-process software proxy. It does not prove distributed worker scheduling, crash recovery under power loss, or multi-service isolation.
