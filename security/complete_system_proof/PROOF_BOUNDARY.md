# Proof Boundary and Assurance Statement

## Established by this branch's executable tests (when CI confirms them)
- The reference gate emits ALLOW only after local structural, freshness, binding, hash checks and an injected attestation verifier returns exactly true.
- Missing verifier, verifier false/exception, malformed or stale evidence, schema mismatch, conflict, sequence gap, request mismatch, and ledger-write failure do not allow.
- Verified violation, payload-hash mismatch, replay, and ledger tampering deny.
- Decision records are SHA-256 hash chained; an independent module recomputes payload and ledger hashes without importing the gate.
- Persisted nonce/sequence state blocks replay after a normal restart using the same intact ledger.
- A process-local lock serializes concurrent calls to one Gate instance; tests cover threads and asyncio.to_thread.

## Tested, not formally proven
- Deterministic property loops over 2,500 randomized attestation outcomes and explicit mutation cases.
- Thread concurrency and asynchronous wrapper behavior in one process.
- Hash-chain integrity and replay behavior with an intact persisted ledger.
- Error paths covered by the named unit tests.

## Assumptions
- The injected attestation verifier is independently implemented, authenticates an issuer using a trusted public key/root, and binds the signature to every evidence field. No production verifier or trust root is supplied by this branch.
- The caller makes this gate mandatory before every side effect and never treats non-ALLOW as permission.
- The clock is sufficiently trustworthy.
- The ledger file is not silently deleted, rolled back, or replaced with a recomputed history. A separately held signed/monotonic checkpoint is required to detect whole-ledger rollback or wholesale rewrite.
- The OS/filesystem correctly implements append, flush, and fsync.

## Explicitly not proven / out of scope
- Universal integration across all repository components, all execution paths, plugins, MCP servers, browser workers, local/remote agents, OS processes, cloud services, or deployments.
- Cryptographic issuer authenticity: the lane defines an attestation-verifier boundary but does not implement a production signature scheme or key management.
- Cross-process or cross-host atomic replay protection. The lock is process-local; multi-instance deployments need a transactional shared nonce/sequence authority.
- TOCTOU elimination between gate decision and the eventual side effect. This requires a capability/handle or transaction boundary that binds authorization to execution.
- Protection against a compromised interpreter, kernel, host, verifier, CI runner, or hardware.
- Formal verification, model checking, exhaustive state-space proof, penetration testing, supply-chain attestation, or deployment certification.
- Complete inventory of every security-relevant decision or proof that no bypass route exists.

## Residual risks and required next gates
1. Integrate the reference gate into every authorization and dispatch boundary, including autonomy, autonomy_core, CIL, consent/policy, MCP/plugin, browser, worker, and external side-effect adapters.
2. Replace test attestors with an independently deployed signature verifier and documented trust-root rotation/revocation.
3. Anchor ledger heads in independently held signed monotonic checkpoints; test deletion, rollback, and whole-ledger rewrite.
4. Add cross-process transactional replay protection and restart/crash consistency tests.
5. Bind authorization to the actual side-effect capability to close TOCTOU.
6. Run repository-wide static call-graph/AST inventory and dynamic bypass tests against every discovered side-effect entry point.
7. Run platform-specific integration, fuzzing, dependency/build, runtime egress, and independent human security review.

**Conclusion:** this lane can establish a narrow, testable fail-closed reference boundary. It cannot establish complete-system security until the integrations and independent proof obligations above are completed.
