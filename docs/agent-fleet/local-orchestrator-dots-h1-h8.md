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
| H3 | Durable offline queue | Dots uses append/fsync JSONL journal, idempotency keys, due-time scheduling, owner-bound maxRetries (0–5), retry backoff capped at five minutes, and delayed cooperative release. No SQLite WAL bridge or GitHub reconnect replay exists. **PARTIAL** |
| H4 | Hash-chained ledger | Canonical JSON SHA-256 event chain, sequence/link checks, and fail-closed replay exist. No signed checkpoint or independent anchor. **IMPLEMENTED IN Dots Core; bounded trust** |
| H5 | GitHub dispatch/evidence | Existing GitHub workflow runs tests. No local Dots-to-`workflow_dispatch` adapter or task-bound artifact reconciliation. **NOT IMPLEMENTED** |
| H6 | Approval gates | Dots has task-digest-bound Ed25519 approvals and signed pause/resume. LocalOrchestrator separately requires its trusted approval verifier. **PARTIAL; retain both gates** |
| H7 | Reconnect reconciliation | No Dots↔GitHub run reconciliation protocol is implemented. **NOT IMPLEMENTED** |
| H8 | Executed integration evidence | Historical Dots CI was 15/21, with six fixture failures. This branch repairs four missing owner-key bindings and two PeerLink test setup errors, then adds lease/retry and API coverage. CI on predecessor SHA `78c52a5cb3b18d4575e96064fc65c81046f75226`: 26/26 Dots core/API tests and 8/8 service-arm evidence tests passed. Current branch head adds the focused CI workflow only; exact-head rerun pending. **CI GREEN ON PREDECESSOR; exact-head rerun pending** |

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

1. Freeze a canonical task envelope with task ID, input digest, source commit,
   capabilities, expiry, and idempotency key.
2. Implement a LocalOrchestrator adapter that retains both approval checks.
3. Implement a GitHub Actions client behind an injected credential provider;
   never store tokens in the repo or journal.
4. Bind dispatch IDs to exact workflow run IDs, full head SHAs, job outcomes,
   artifact IDs/digests, and a validated result envelope.
5. Add reconnect tests for duplicate delivery, partial acknowledgments,
   expired leases, stale completion, branch-tip drift, artifact expiration,
   and clock skew.
6. Run the focused Dots suite, Orchestrator regression suite, and fake-transport
   end-to-end suite on this exact branch head before any live dispatch.

## Executed GitHub evidence (2026-12-26)

- Dots hardbake run `51947018507` on `e4367aebcdbbc08af77c7bcea7f2262c30fae36f`: syntax checks passed; 26/26 Dots core/API tests and 8/8 service-arm contract tests passed.
- Six-arm workflow run `51947018513` on the same SHA: all 6 arm jobs and evidence-ledger job completed successfully; 171/171 reported tests passed; aggregate was **ABSTAIN**, not PASS: 4 PASS, 0 FAIL, 2 ABSTAIN (quality-gate and pbpk-diagnostic). No model inference was executed.
- Consolidated artifact ID `17911751333`, ZIP digest `sha256:1d1151f9f147dacc437ddbb180fd4a8e82e68ea8f54c88404d16effcdd1e38a5`; final ledger record hash `618e7e912f32b97ee8beffb3a887e1bc2328638f1080176658b7ce3bc1cb83ba`.
- An earlier run `51946987180` was cancelled by the previous `cancel-in-progress: true` policy and lacked four arm artifacts. The workflow now disables in-progress cancellation and the aggregate records missing arms as ABSTAIN.

## Verification boundary

No local Windows host, browser profile, loopback service, GitHub credential,
or model backend was accessed. No workflow_dispatch, model inference,
PeerLink call, or external side effect was initiated. CI must complete before
any imported Dots capability is marked VERIFIED on this branch.
