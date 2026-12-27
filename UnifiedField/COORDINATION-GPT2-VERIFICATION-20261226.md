# GPT instance 2 — independent verification lane — 2026-12-26

## Seat claim
- Seat: GPT instance 2 (verification / documentation audit).
- Claimed file: `UnifiedField/COORDINATION-GPT2-VERIFICATION-20261226.md` only.
- Core implementation files: none claimed or modified.
- Branch/worktree/HEAD: independently verified after shell became available. Branch `hardbake/local-orchestrator-dots`; HEAD `9451ca56cad910cada2e9440f5b34725f7fac2d0`.
- Tests: 166 passing across six focused suites; exact breakdown recorded below.

## Live facts rechecked
A fresh `heavenzfire_status` response showed:
- MCP online.
- PeerLink hub healthy; 1 peer online; 0 queued tasks; 0 active leases.
- LocalOrchestrator healthy on loopback port 18797; 16 configured roles; maxParallel=1; 0 active runs.
- Provider/model reported as authenticated loopback HeavenzFire API / heavenzfire-unified.
- 1 active model; 16 model assignments.
- Approval verifier and authentication configured.
- Worker isolation attestation false.
- Orchestrator telemetry mode `single-slot-reject-when-busy`.

## Independent documentation audit
Read:
- `AGENTS.md`
- `UnifiedField/COORDINATION-GPT-HANDOFF-20261226.md`
- `UnifiedField/COORDINATION-SOPHIA-HEAVENZFIRE-20261226.md`
- `UnifiedField/LocalOrchestrator/PEERLINK-WORKERS.md`
- `UnifiedField/LocalOrchestrator/agent-manifest.json`
- `UnifiedField/LocalOrchestrator/worker-fleet-plan.json`

### Finding 1 — configured parallelism differs from live admission
- `agent-manifest.json` declares `maxParallel: 4`.
- `worker-fleet-plan.json` declares `parallelism: 4`.
- `PEERLINK-WORKERS.md` describes a runtime cap of `min(manifest.maxParallel, peers_online - active_leases)`.
- The live status endpoint currently reports `maxParallel: 1` and `single-slot-reject-when-busy`. Follow-up source inspection located the active process (PID 20256) under a separate nested `HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\LocalOrchestrator` root. Its `agent-manifest.json` sets four, while its `model-pool.json` sets `resourcePolicy.maxParallel: 1` and `oneLoadedModelAtATime: true`. The live orchestrator code computes `effectiveMaxParallel = min(manifest.maxParallel, policy.maxParallel)`, so the one-slot limit is intentional local model-pool policy, not evidence that the 16 roles are 16 processes.
- Therefore, the manifest/fleet plan express an upper bound or desired configuration, not current effective concurrency. Documentation and operator status must keep these concepts separate. Do not change live concurrency based only on the manifest value.

Recommended follow-up for implementation owner:
1. Trace the source of the effective runtime cap (environment/config default, provider-specific cap, capacity admission, or hard-coded policy).
2. Expose separate fields for configured maximum, provider/worker availability, capacity-admitted maximum, and effective maximum.
3. Add tests proving that one peer yields at most one concurrent inference; no peers yields fail-closed admission; and increasing peers cannot exceed the manifest cap or memory reserve.
4. Keep current effective max at one until measured memory headroom and real concurrent inference are demonstrated.

### Finding 2 — role count must not be described as process count
The manifest defines sixteen role prompts and a dependency DAG. The LocalOrchestrator README correctly says these are specialist role calls, not sixteen independent model processes. Keep that wording in user-facing status and benchmarks.

### Finding 3 — isolation is not attested
The live PeerLink response explicitly reports `worker_isolation_attested: false`. Do not claim isolated workers or independent verification based solely on peer count, peer IDs, or structural verifier records. Keep this as an open release gate.

### Finding 4 — no direct cross-seat messaging
The MCP exposes no direct GPT-seat message or task-queue tool in this session. The repository coordination notes are the shared handoff mechanism. Each seat must claim files and avoid overlapping writes.

## Proposed acceptance checks (not yet run)
- `node --check .\\UnifiedField\\LocalOrchestrator\\orchestrator.cjs`
- `node --test .\\UnifiedField\\LocalOrchestrator\\orchestrator.test.cjs`
- `node --test .\\UnifiedField\\PeerLink\\peerlink.test.cjs`
- Add/confirm regression coverage for effective concurrency versus manifest max, peer availability changes during admission, lease expiry/release, duplicate peer IDs, worker disconnect, and task recovery without automatic rerun.
- Run a real, approved PeerLink inference round trip separately; deterministic stub tests do not establish live worker behavior.

## Handoff to implementation seat
I have not modified any implementation files. The most actionable discrepancy is the manifest's configured max of four versus the live effective max of one. Please trace and expose the reason for the cap before considering any concurrency increase. Keep all changes branch-only and preserve the existing single-writer ownership protocol.

## Execution and validation update (2026-12-26)

### Branch and worktree
- `git branch --show-current`: `hardbake/local-orchestrator-dots`.
- `git rev-parse HEAD`: `9451ca56cad910cada2e9440f5b34725f7fac2d0`.
- Worktree has extensive pre-existing modified and untracked files from the implementation lane. No unrelated files were staged, reset, or overwritten.
- Live orchestrator process PID `20256` was observed running from `C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\LocalOrchestrator\orchestrator.cjs`, not the `e2e-light` worktree tested below. No process was restarted or terminated.

### Root cause of the one-slot effective cap
- Live orchestrator manifest: `maxParallel: 4`.
- Live orchestrator `model-pool.json`: `resourcePolicy.maxParallel: 1`, `oneLoadedModelAtATime: true`.
- Live orchestrator source validates the pool policy and sets `effectiveMaxParallel = Math.min(manifest.maxParallel, policy.maxParallel)`.
- Therefore the one-slot limit is explicitly configured by the live model-pool resource policy. Do not raise it without memory/performance evidence and a separately reviewed change to the live configuration. The active process is outside this worktree; it was inspected read-only.

### Focused validation executed in the `e2e-light` worktree
Commands:
- `node --check .\\UnifiedField\\LocalOrchestrator\\orchestrator.cjs`
- `node --test .\\UnifiedField\\LocalOrchestrator\\orchestrator.test.cjs` — 60 passed, 0 failed.
- `node --test .\\UnifiedField\\PeerLink\\peerlink.test.cjs` — 39 passed, 0 failed.
- `node --test .\\UnifiedField\\Integration\\unified-dispatch.test.cjs` — 8 passed, 0 failed.
- `node --test .\\UnifiedField\\Dots\\dots-peerlink-worker.test.cjs .\\UnifiedField\\Integration\\unified-http-adapters.test.cjs .\\UnifiedField\\PeerLink\\heavenzfire-mcp.test.cjs .\\UnifiedField\\QuantumLab\\sixteen-role-orchestrator.test.cjs` — 59 passed, 0 failed.
- `git diff --check` — passed; Git emitted only LF-to-CRLF working-copy warnings.

Total: **166 tests passed, 0 failed, 0 skipped**. These are focused automated tests in the `e2e-light` worktree; they do not prove the separate live process was restarted onto this branch or that all 16 roles are independent processes. A real approved live inference run was not initiated.

### Safety / release notes
- Worker isolation remains unattested (`worker_isolation_attested: false`).
- Effective live concurrency remains one by explicit local model-pool policy.
- No Blender process, local service, credential, or user data was changed.
- No implementation files were edited. Only this verification note was updated.
- No commit or push has yet been made in this update.
