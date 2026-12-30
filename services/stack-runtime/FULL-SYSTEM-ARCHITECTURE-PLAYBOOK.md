# HeavenzFire full-system architecture and operations playbook

**Implementation branch:** `hardbake/local-orchestrator-dots`
**Baseline HEAD inspected:** `cb7e09b660bce1f5e3899ca615410d247d77eced`
**Evidence rule:** distinguish source contracts, unit-test results, live host observations, and unverified integrations. This document is a measured integration map, not a production-readiness claim.

## 1. Target topology

```text
Windows sign-in / Scheduled Task (limited current user)
                  |
                  v
services/stack-runtime/start_stack.ps1
  |-- RAM admission >= 1536 MiB; local concurrency = 1
  |-- HeavenzFire MCP :18888 (DPAPI CurrentUser; shell/tunnel off)
  |-- CANOPY :18992 / GUARDIAN :18994
  |     |-- PeerLink :18990
  |     |-- Local Orchestrator :18797
  |     |-- ROOTKEEPER :18993
  |-- Avatar Body :8799 (emulation only)
  |
  +--> DevPlugin stdio MCP (local-only control surface)
          |-- service health / launcher / RAM admission
          |-- Dots brain: real inference OR counted fail-closed
          |-- receipts + hash chain / DLQ / checkpoint
          +-- online swarm admission (separate from local inference)
                  |-- 20-25 task JSON batches
                  |-- exact model ID + generateContent verification
                  |-- shared project quota lease (required)
                  |-- workflow_dispatch matrix fanout
                  +-- per-shard worker identity and receipts
```

The components are separate processes with explicit loopback interfaces. The launcher composes existing entrypoints; it does not replace their service implementations.

## 2. Component contracts and current evidence

| Component | Existing implementation | Evidence / remaining gap |
|---|---|---|
| MCP | `UnifiedField/PeerLink/Start-HeavenzFire-MCP.ps1`, `heavenzfire-mcp.cjs` | HTTP health verified on 18888; listener PID observed as 14736. Launcher uses DPAPI CurrentUser and defaults shell/tunnel off. |
| PeerLink | `UnifiedField/PeerLink/peerlink-hub.cjs` | HTTP health verified on 18990; listener PID observed as 18204. |
| Orchestrator | `UnifiedField/LocalOrchestrator/orchestrator.cjs` | HTTP health verified on 18797; listener PID observed as 31192. Existing orchestrator health reports 16 agent roles; this does not prove 16 real inference workers. |
| CANOPY/GUARDIAN/ROOTKEEPER | `services/canopy-supervisor/` | Existing tests pass; guardian restart behavior is covered by tests. Scheduled recovery is user-session scoped and does not recover power loss, failed logon, or a hung host. |
| Unified launcher | `services/stack-runtime/start_stack.ps1` | Added in this branch; 5 policy tests and PowerShell parser checks pass. A real launch canary correctly denied at 775 MiB free RAM. |
| Scheduled task | `services/stack-runtime/install-stack-task.ps1` | Installer authored and parsed; not installed. Task configuration is AtLogOn plus five-minute retry, limited user. Actual reboot survival remains unproven. |
| DevPlugin | `UnifiedField/DevPlugin/` (concurrent untracked work) | Has local tool definitions, local service endpoints, brain inference, receipt/DLQ/checkpoint code. Test execution currently has 2 failing test files because BOM-prefixed JSON is passed to `JSON.parse`. |
| Dots brains | DevPlugin inference tool path and `UnifiedField/Dots/` | Real local inference is gated by model presence and RAM. A fail-closed result is not inference. Need a live model/runtime and worker-level receipts to prove brain execution. |
| Online swarm | `UnifiedField/OnlineSwarm/` (concurrent untracked work) | 8 tests pass: exact model verification, 25-task batching, strict parse, quota denial, 256 partition cap, WAL/checkpoint. Current adapter is Gemini-specific; live inference not established. |
| GitHub matrix | `.github/workflows/online-swarm-shard-supervise.yml` | Existing workflow_dispatch is branch-restricted and uses job token + OIDC. Observed matrix max-parallel is 32 and accepted shard_count is 1-32, not the requested 64/256 operational target. |
| Avatar | `UnifiedField/AvatarBody/` | 9 tests pass across body and server-security suites. Service is not currently listening on 8799. New launcher starts/reuses and verifies it. DevPlugin MCP tool exposure for avatar health is still a required integration handoff. |

## 3. Admission and execution rules

### Local execution

- Minimum free memory is 1,536 MiB. The launcher does not lower this threshold.
- Local inference concurrency is one.
- Verify the exact model is already installed; never pull/download a model during admission.
- If memory, model, engine, or service health is unknown, return fail-closed and write a receipt. Do not label a planned worker as running.
- Never kill Blender, Talk, Ollama, or an unrelated process to create capacity.

### Online execution

- Pack 20-25 microtasks per provider call. Require one unique result for each submitted task; malformed, duplicate, missing, or foreign IDs fail the entire batch closed.
- Verify the exact fast/lite model ID against the authenticated provider model list and required capability before inference.
- Enforce free-tier-only policy and no paid fallback. Unknown RPM, TPM, RPD, remaining daily quota, or concurrency means deny.
- A shared atomic project-quota lease is mandatory across independent runners. Per-runner counters do not enforce a shared project quota.
- Provider timeout is 8-10 seconds; timeout outcomes are DLQ-counted and checkpointed.
- The current workflow is limited to 32 matrix shards. The runner's 256 partition ceiling is not evidence that GitHub Actions launched 256 jobs.
- GitHub job token identity and OIDC audience/subject must be least-privilege and scoped to the run. Do not persist token values in receipts or logs.

## 4. Truthful accounting

Maintain independent counters, never derive one from another:

- `logical`: admitted task intent, including tasks denied before inference.
- `concurrent`: peak simultaneously executing provider/local inference calls, not logical workers.
- `inference`: tasks with a real provider response validated against the submitted task IDs.
- `failClosed`: tasks denied or failed without a validated inference result.
- `dlq`: failed/denied tasks with durable dead-letter records.
- `receipts`: durable per-worker outcome records, hash-chained and flushed.

Each receipt binds `runId`, `shardId`, `workerId`, sequence, status, model identity, counters, prior hash and current hash. Do not put prompt/response content or credential values in the ledger. Checkpoint only after WAL flush; resume from the last verified receipt/checkpoint pair. A worker registration, queued job, mock, test fixture, or matrix plan is not an inference receipt.

## 5. Avatar-to-DevPlugin integration contract

Avatar Body's `/health` returns `service`, `mode`, `sensoryMode`, `agentCount`, `registrySchema`, and `physicalActuationEnabled`. The plugin integration should add a read-only `hf_dev_avatar_status` tool that:

1. Fetches `http://127.0.0.1:8799/health` with a short timeout and redirects disabled.
2. Accepts only `service === 'heavenzfire-avatar-body'` and `ok === true` as UP.
3. Returns only the health fields above; it must never infer hardware connectivity or physical actuation.
4. Reports DOWN/UNKNOWN on timeout, invalid JSON, identity mismatch, or non-200 response.
5. Adds the Avatar Body status to the existing launcher/system status result without changing the swarm's task counters.

This is not yet wired into the concurrent untracked DevPlugin server file. The launcher can verify Avatar Body separately; plugin integration remains incomplete until the tool and its tests land in DevPlugin.

## 6. Operational commands

From the repository root in PowerShell:

```powershell
.\services\stack-runtime\start_stack.ps1
.\services\stack-runtime\install-stack-task.ps1
node --test .\services\stack-runtime\stack-runtime.test.cjs
node --test .\UnifiedField\OnlineSwarm\online-swarm.test.cjs
node --test .\services\canopy-supervisor\supervisor.test.cjs .\services\canopy-supervisor\rootkeeper.test.cjs .\services\canopy-supervisor\guardian.test.cjs
node --test .\UnifiedField\AvatarBody\avatar-body.test.cjs .\UnifiedField\AvatarBody\avatar-body-server.security.test.cjs
```

The task installer is intentionally separate from startup. Inspect task name/state before installing. Do not install a duplicate task or silently replace an existing task.

## 7. Current observed run record

- Branch: `hardbake/local-orchestrator-dots`; inspected base HEAD: `cb7e09b660bce1f5e3899ca615410d247d77eced`.
- Local stack launcher canary: `FAIL_CLOSED_RAM_GATE`; measured free RAM 775 MiB; required 1,536 MiB; exit code 23; services started by that canary: zero.
- Existing host HTTP health: MCP UP (PID 14736), PeerLink UP (listener PID 18204), orchestrator UP (listener PID 31192). Avatar Body port 8799 was not listening at inspection.
- OnlineSwarm unit suite: 8 passed, 0 failed; this is fixture-based validation, not a provider call.
- CANOPY supervisor: 6 passed; ROOTKEEPER: 5 passed; GUARDIAN: 8 passed.
- Avatar Body + server security: 9 passed.
- DevPlugin suite: 5 assertions passed; 2 test files failed to load due BOM-prefixed JSON parse errors.
- Stack Runtime tests: 5 passed; both PowerShell files parse with zero syntax errors.
- No cloud workflow was dispatched, no provider inference was made, and no scheduled task was installed in this run.

## 8. Completion gates before calling this system end-to-end

1. Fix and re-run DevPlugin BOM parsing tests; independently review its tool schemas and zero-telemetry boundary.
2. Complete the five-provider fast/lite catalog with exact model IDs and fail-closed credential/quota admission; current 12-entry local runtime catalog is not five cloud providers.
3. Implement and verify a shared atomic quota lease; current workflow references a configured lease URL but its existence/authorization is not verified here.
4. Reconcile matrix ceiling/inputs with the requested concurrency and 256-shard design; run only a one-shard synthetic canary after explicit dispatch approval and quota admission.
5. Add per-worker Dots identity and real inference receipts; prove at least one genuine inference before scaling.
6. Wire `hf_dev_avatar_status` into DevPlugin and add mocked + live loopback tests.
7. Install the scheduled task only after inspection and approval; perform a real reboot/restore drill and verify service PIDs, health, receipt chain and checkpoint continuity.
8. Repeat RAM/port/PID/branch/HEAD checks, run the full test set, independently review the diff, and preserve all unrelated dirty work.

**Status:** local integration launcher and evidence playbook implemented; full end-to-end system remains PARTIAL / NOT PROVEN until the gates above are satisfied.

\n