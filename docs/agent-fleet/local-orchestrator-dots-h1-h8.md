# LocalOrchestrator ↔ Dots ↔ GitHub worker integration

**Target branch:** `hardbake/local-orchestrator-dots`  
**Repository:** `HeavenzFire/HeavenzFire`  
**Base main SHA:** `7696acf3b779714d85439353fb422ca30708d440`  
**Source import:** only the Dots Core subtree and focused workflow were
copied from `feat/heavenzfire-dots-core-20261222`. That source branch was
39 commits ahead and 221 behind current main; it was not merged wholesale.

## Port ownership (verified from current main source)

| Port | Existing owner | Purpose |
|---:|---|---|
| 11800 | `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs` | Inference gateway |
| 18797 | `UnifiedField/LocalOrchestrator/orchestrator.cjs` | Local orchestration API |
| 18799 | `UnifiedField/Dots/dots-server.cjs` | Dots task/approval/lease API |
| 18990 | `UnifiedField/PeerLink` | PeerLink transport |

**11800 is not available for a Dots control API.** No service, port, firewall,
or host configuration was changed.

## H1–H8 evidence ledger

| Gate | Capability | Current state |
|---|---|---|
| H1 | Dots core/API and narrow adapters | Dots Core, loopback API, owner CLI, and opt-in PeerLink adapter imported. LocalOrchestrator remains a separate service. **PARTIAL** |
| H2 | Worker identity and leases | Dots worker IDs, capability filters, expiring leases, fenced heartbeat/release, generation fencing, and replay-validated lease events now exist. Cross-service lease reconciliation is not wired. **PARTIAL** |
| H3 | Durable offline queue | Dots uses append/fsync JSONL journal, idempotency keys, due-time scheduling, owner-bound maxRetries (0–5), capped backoff, delayed cooperative release, and fenced heartbeats. No SQLite WAL bridge; GitHub reconnect replay is handled by the separate H7 evidence protocol. **IMPLEMENTED CORE; PARTIAL cross-service durability** |
| H4 | Hash-chained ledger | Canonical JSON SHA-256 event chain, sequence/link checks, and fail-closed replay are verified. Added owner-signed Ed25519 checkpoints bound to exact sequence/head/task count and a CLI verifier. Independent off-host timestamp/anchor remains an operational step. **IMPLEMENTED; bounded trust** |
| H5 | GitHub dispatch/evidence | Added an off-by-default injected workflow-dispatch adapter, exact task digest/source commit binding, hardbake-only ref, fsynced idempotency ledger, and no-automatic-retry handling. The allowlisted Dots workflow validates required inputs and emits a task-bound artifact. No live workflow dispatch was made. **IMPLEMENTED CONTRACT; transport disabled** |
| H6 | Approval gates | Dots dispatch endpoint requires a queued, owner-approved task. LocalOrchestrator retains its independent trusted approval verifier for model execution; the two approvals are not conflated. **DUAL GATES PRESERVED; shared signed envelope not implemented** |
| H7 | Reconnect reconciliation | Added a read-only GitHub API verifier for exact workflow run path/ref/commit/status and artifact ID/name/digest/expiry, plus exact task binding, clock skew, duplicate delivery, and current worker/lease generation. Successful reconciliation completes the Dots task with verified evidence. Credential provider and API transport are still injected, not wired to a live service. **IMPLEMENTED CONTRACT; live transport pending** |
| H8 | Executed integration evidence | Latest tested code head `3cb7cf0f1e4c5372956e0fe18821eb67b1ec24db`: PeerLink workflow 229/229 tests passed, including the Digital Brain→Avatar Body sensory proxy, corrupt-memory fail-closed behavior, vision UI abstention, per-agent recurrent state, and safe solar builder checks (4/4); Python AST check and Windows PowerShell parser passed. Dots workflow at `415aeb90a4bb0dd168faa8ac8cf0a4a9c1d7711a`: 51/51 Dots tests and 9/9 service-arm contract tests passed. Bounded service-arm workflow at `a678545c66533e797d143af737692a0327f86553`: 177/177 checks passed; 4 arms PASS, 2 ABSTAIN, 0 FAIL, ledger verified. No real workflow dispatch, model inference, or Blender scene execution was performed. **CI GREEN; live integrations ABSTAIN** |

## Authority and dispatch contract

- Dots is the admission and lease authority for Dots tasks.
- Workers claim only explicitly assigned task types/capabilities.
- Models cannot approve tasks, mint owner signatures, pause/resume Dots,
  or widen their own capabilities.
- A Dots approval is not automatically a LocalOrchestrator approval.
  The Orchestrator's existing trusted verifier remains a second gate until
  a shared signed envelope is designed and independently tested.
- GitHub Actions jobs are ephemeral validation workers. They must not receive
  private task payloads, local bearer tokens, owner private keys, or provider
  credentials.
- A future GitHub dispatch adapter must be OFF by default; accept only an
  allowlisted workflow and non-main ref; send opaque task IDs/digests only;
  enforce idempotency, bounded retries, and exact run/commit/artifact binding.
- No 72-worker launch, Cloud Hive, quota bypass, merge, send, spend, contact,
  delete, or host reconfiguration is authorized by this branch.

## Next gates

1. Implement the production GitHub API evidence verifier behind read-only API access; keep the workflow-dispatch adapter disabled until explicitly enabled.
2. Export the signed Dots checkpoint to an independent protected backup location; do not treat a same-host copy as an independent timestamp authority.
3. Design a cross-service lease envelope so Dots and LocalOrchestrator can correlate ownership without collapsing their separate approval gates.
4. Verify the current branch head, artifact digest, artifact availability, and exact run metadata through the trusted verifier before accepting any reconnect result.
5. Keep SQLite WAL as an optional future queue backend; the current append/fsync JSONL journal remains the authoritative offline queue.
6. Repeat exact-head Dots, Avatar Body, PeerLink, and Orchestrator CI after the next integration commit.

## Executed GitHub evidence (2026-12-26)

- Dots hardbake run `51947018507` on `e4367aebcdbbc08af77c7bcea7f2262c30fae36f`: syntax checks passed; 26/26 Dots core/API tests and 8/8 service-arm contract tests passed.
- Six-arm workflow run `51947018513` on the same SHA: all 6 arm jobs and evidence-ledger job completed successfully; 171/171 reported tests passed; aggregate was **ABSTAIN**, not PASS: 4 PASS, 0 FAIL, 2 ABSTAIN (quality-gate and pbpk-diagnostic). No model inference was executed.
- Consolidated artifact ID `17911751333`, ZIP digest `sha256:1d1151f9f147dacc437ddbb180fd4a8e82e68ea8f54c88404d16effcdd1e38a5`; final ledger record hash `618e7e912f32b97ee8beffb3a887e1bc2328638f1080176658b7ce3bc1cb83ba`.
- An earlier run `51946987180` was cancelled by the previous `cancel-in-progress: true` policy and lacked four arm artifacts. The workflow now disables in-progress cancellation and the aggregate records missing arms as ABSTAIN.

## Verification boundary

Authenticated HeavenzFire MCP was used for read-only workstation health, process, RAM,
port, and Git diagnostics. The Blender scene was not launched because available RAM
was 0.78 GB and the Blender bridge had no listener. No browser profile, GitHub
credential, workflow_dispatch, model inference, or PeerLink task was used. Branch
commits and GitHub Actions CI were performed only on the authorized hardbake branch.
The dispatch adapter remains disabled unless explicitly configured with an injected
credential provider, transport, and trusted evidence verifier. CI proves contract
tests, not a live host deployment or live GitHub dispatch.
