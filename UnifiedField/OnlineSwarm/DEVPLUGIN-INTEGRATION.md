# DevPlugin integration boundary

The current DevPlugin worktree is untracked and owned by parallel work. Do not stage, rewrite, reset, or modify files under UnifiedField/DevPlugin from this workstream.

Observed plugin wiring already points to this user's own loopback services:
- MCP health: http://127.0.0.1:18888/health
- PeerLink health: http://127.0.0.1:18990/health
- Orchestrator health: http://127.0.0.1:18797/health
- Local RAM guard: 1536 MiB
- Local concurrency: 1

The plugin currently exposes hf_dev_swarm_launch but its dispatch path remains fail-closed. The online implementation in this directory is separate and tested. To complete integration, the owning DevPlugin workstream must register a new tool that constructs OnlineSwarm with:
1. createGeminiAdapter() for exact model-list verification and real generateContent calls.
2. acquireQuotaLease() for a shared, atomic quota reservation authenticated by the job-scoped GitHub OIDC identity.
3. The quota values and free-tier-only policy from the project-specific AI Studio rate-limit view.
4. The online task batch and receipt/DLQ/checkpoint state paths.

Do not wire the online runner to the local Ollama engine as an implicit fallback. Local inference remains RAM-gated at concurrency 1. Online inference is separately quota-gated.

No shared atomic quota-lease service was found or configured in this execution. Until one is available, every online dispatch fails closed.
