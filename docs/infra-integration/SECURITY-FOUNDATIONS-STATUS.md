# Unified Field Infrastructure Consolidation — review boundary

This integration branch assembles independently developed security, orchestration, worker, safety, and archive modules from the W1/W2/W3/W4/G6/G7/G8 workstreams. It is a review bundle, not a claim that every module is already wired into every production path.

## Included
- W1 Ed25519 signed packet envelope and strict parser/replay-chain reference implementation.
- W2 deterministic RNG/logical-time scheduler and deterministic worker-lease changes are already on `main`; PR #330 is stale relative to current main and is not copied again.
- **W3 local-first voice foundation:** local Whisper.cpp/Piper process adapters, loopback voice service, explicit per-capture consent contract, transcript review metadata, interruption hooks, and fake-engine tests. This is a foundation, not a completed microphone-to-avatar product.
- W4 deny-by-default HTTPS egress policy module and adversarial tests.
- G6 process-level worker pilot, using the W2 worker-lease registry; only the synthetic local SHA-256 handler is exercised.
- G7 deterministic companion safety policy primitives and unit tests.
- G8 dual-hash archive format, migration validation, tests, and continuity archive workflow hook.

## Explicit integration boundaries (not production claims)
- W1 is not yet wired into PeerLink, the sixteen-role runner, or a durable production trust/key service. The module's in-memory chain store is a reference implementation; production requires atomic durable storage, key custody/rotation/revocation, and transport integration.
- W4 is a request adapter, not a transparent OS firewall. Applications must route requests through it. Its tests use injected DNS/transport doubles; live network enforcement and custom adapter correctness are not proven.
- G6 proves separate local processes can exercise the existing durable lease registry with a deterministic allowlisted compute handler. It does not prove LLM throughput, multi-host consensus, or 1,000 deployed model agents.
- G7 policy functions are not integrated into a production conversation/avatar pipeline. HMAC digest shape validation does not prove that callers used a fresh secret session key or erased it.
- G8 dual hashes detect content changes relative to a manifest; they do not prove authorship, trusted time, or resistance to replacement of both data and manifest. Independent restore drills and externally anchored signatures remain future work.
- W3 local STT/TTS was not identified as an open PR or verified implementation in the current PR inventory. Existing merged Sophia Room work is not evidence of local STT/TTS end-to-end operation.
- PR #322's alternate HMAC atomic contract is deliberately excluded: its recorded Node 20/22 tests failed 1 of 13, the same failing assertion appeared on Node 24 cross-review, and an independent review identified shared-key role isolation and evidence-reference binding limitations. W1's Ed25519 module is retained as a stronger standalone packet-authentication foundation, but it is not yet an integrated replacement.
- W5 pediatric oncology audit PR #331 remains a separate audit workstream; it is not mixed into the infrastructure code package.

## Validation policy
- No CI job is considered successful unless GitHub reports conclusion `success`.
- Queued, in-progress, cancelled, action_required, and missing workflow runs are not passes.
- Synthetic tests do not establish real-world safety outcomes. Child safety/family wellbeing outcomes require independently measured, privacy-preserving deployment evidence.
- No external contact, posts, spending, or merge is authorized by this branch.
