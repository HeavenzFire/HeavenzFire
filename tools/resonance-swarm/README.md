# Resonance / Truth Swarm

Local-first, resource-bounded worker orchestrator for ZDH. Uses local Ollama only; no cloud agents or remote peers.

## Components
- swarm-orchestrator.mjs: rotating proposer/verifier roster, bounded concurrent inference, durable FIFO task queue with leases/retries/recovery, serialized hash-chained evidence ledger, cross-verification, and gated growth.
- Invoke-ResonanceSwarm.ps1: Windows bridge; verifies Ollama/model, probes the authenticated loopback control-plane health endpoint using user-scoped HF_LOCAL_TOKEN, measures CPU/RAM, verifies Git branch/divergence, and optionally publishes only the current feature branch.
- swarm-orchestrator.test.mjs: nine tests for ledger integrity under concurrent writes, verifier independence, worker rotation, semaphore bounds, end-to-end consensus, queue persistence/leases/retries, and evidence capture.

## Run
    .\\Invoke-ResonanceSwarm.ps1
    .\\Invoke-ResonanceSwarm.ps1 -Task "Summarize this evidence" -EvidenceFile "C:\\path\\to\\evidence.txt"

State defaults to %LOCALAPPDATA%\\HeavenzFire\\ResonanceSwarm. The task queue and evidence ledger share a hash-chained JSONL journal. Claimed tasks have renewable, expiring leases and bounded retries; interrupted tasks are re-queued after lease expiry. Multiple queued tasks are drained in batches up to the measured inference concurrency.

## Truth and resonance gates
1. Proposer identity rotates across the roster. Two distinct worker identities independently review each proposal; the proposer is excluded from verifier selection.
2. Both reviewers must accept with confidence >= 0.85 and report no unsupported claims.
3. Proposal evidence IDs must resolve to evidence captured by the explicit file-reading adapter. The adapter records the resolved path, byte count, and SHA-256; the ledger verifies its hash chain. A hash proves content integrity, not source authenticity or factual truth.
4. Resonance score = 0.50 x verifier agreement + 0.30 x evidence integrity + 0.20 x mean reviewer confidence. Acceptance requires score >= 0.97, unanimous accept votes, two distinct reviewers, valid proposal evidence IDs, and no unsupported-claim flags.
5. Growth requires accepted consensus, valid evidence, and a nonzero measured resource ceiling. New workers join the rotating proposer/verifier roster.
6. Missing evidence, disagreement, self-votes, ledger tampering, or a closed resource gate yields abstention/no growth.

This is an operational acceptance rule, not proof of metaphysical truth. LLM confidence is not calibrated probability; hashes prove integrity, not authenticity. Independent review and evidence provenance remain necessary.

## Resource model
Logical worker identities are separate from simultaneous inference slots. Capacity is min(CPU headroom, configured worker maximum, floor((available RAM - 768 MiB) / 2.35 GiB)). Model is pinned to qwen2.5:3b; no silent fallback. When the memory gate is closed, inference is refused rather than risking OOM.

## Control plane and Git
The bridge probes http://127.0.0.1:8765/health with user-scoped HF_LOCAL_TOKEN and never logs the token. It does not assume undocumented task APIs. Git operations refuse main/master, fetch and compare the current feature branch, and push only that branch when -PublishBranch is explicitly supplied. No merge is performed.

## Security
Loopback only; no remote listeners, telemetry, privilege elevation, arbitrary shell task execution, or cloud fallback. Evidence is explicit-file capture and content-addressed. Keep secrets out of prompts and ledger entries.