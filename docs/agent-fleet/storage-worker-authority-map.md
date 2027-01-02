# HeavenzFire storage, worker, and authority map

**Evidence baseline:** repository `HeavenzFire/HeavenzFire`, `main` commit
`7696acf3b779714d85439353fb422ca30708d440` (2026-12-26). This is a
source inventory, not a live inspection of Zach's browser profile or local
machine. No storage values, cookies, tokens, or credentials were collected.

## Executive boundary

HeavenzFire has several real storage and worker mechanisms, but they are
not one unified service. Browser-origin storage, Chrome extension storage,
local filesystem ledgers, SQLite databases, GitHub Actions artifacts, and
workflow state have different owners and failure domains. Do not treat one
as a replacement for another.

GitHub Actions service arms are **ephemeral CI jobs**, not persistent Dots
agents. The six arms execute fixed validation scripts; they do not create
six independent model sessions, do not hold durable identity, and do not
receive arbitrary tools. The 16-role orchestrator is a bounded model-call
DAG, not proof of sixteen independent model processes. The 72-job workflow
is repository-validation sharding, not 72 autonomous model agents.

## Storage inventory

| Surface | Source evidence | What it stores / does | Boundary |
|---|---|---|---|
| Web LocalStorage | `UnifiedField/BrowserBridge/HeavenzFire-144A-Tasker.html`; `UnifiedField/QuantumLab/Selene-World.html` | Tasker local task cache (`hf144_tasks`); Selene visit memories (`selene.world.memories`, capped at 50) | Origin-scoped UI state, not canonical shared task authority |
| Chrome extension storage | `UnifiedField/AttentionGuard/service-worker.js`; `manifest.json` | User-selected domains and focus-session state via `chrome.storage.local` | Local extension state; extension permissions bound to declared APIs |
| Service-worker Cache Storage | `planetary-mesh-operational/sw.js`; `workers/iot-1-legion/web/service-worker.js` | Static shell caches and offline fallback behavior | Origin-scoped cache; lifecycle and cache namespace must be audited per app |
| BrowserBridge inspection | `UnifiedField/BrowserBridge/background.js`; `manifest.json` | User-gesture tab inspection of service-worker registrations and bounded snapshots sent to loopback | Observation bridge, not a service-worker owner or canonical storage |
| Local task ledger | `UnifiedField/LocalOrchestrator/task-ledger.cjs`; `README.md` | Append-only JSONL task snapshots, exclusive lock, fsync, torn-final-record recovery | Single-host local filesystem; not a distributed database |
| Worker lease ledger | `UnifiedField/LocalOrchestrator/worker-lease-registry.cjs` | Hash-chained lease events, claims, heartbeats, retries, and worker/task projections | Single-host filesystem coordination; not multi-host consensus |
| Commander state | `Commander/server.cjs`; `Commander/workers.json` | Local allowlisted process specs, approval records, event ledger | Local loopback control plane; process-local pairing token is not durable identity |
| SQLite | `data_api.py`, `unified_field/public_evidence.py`, `unified_field/impact_ledger.py`, `src/objectives/engine.py`, `sovereign_wiring/server.py` | Several application-specific databases and local poller state | SQLite is present; one canonical database/schema is not established |
| FTS5 / vector DB | Repository searches for `CREATE VIRTUAL TABLE`, FTS5, Qdrant, and vector-client dependencies | No implementation established by this inventory | UNKNOWN; absence is not proven by a bounded search |

### Storage risks to carry forward

- The IoT Legion worker's activation handler deletes every Cache Storage entry
  except its own cache name. If multiple apps share one origin, this can remove
  caches owned by other apps. Scope cleanup to an app-specific cache prefix
  before treating that worker as multi-app safe.
- Browser LocalStorage and extension storage are not interchangeable and are
  not visible to a repository-only audit. Live origin/profile inspection is
  still required to establish current registrations and stored keys.
- JSONL ledgers and SQLite files need explicit backup, recovery, migration,
  and ownership policies. A hash chain detects modification; by itself it
  does not authenticate the author or prevent truncation/replacement.

## Worker inventory

| Worker surface | Source | Actual execution | What is proven / not proven |
|---|---|---|---|
| Dots service arms | `.github/workflows/dots-service-arms.yml`; `scripts/dots-service-arms.mjs` | Six fixed validation arms, max parallel 3, eight-minute job timeout, artifacts plus aggregate ledger | Ephemeral CI jobs; not model inference or persistent agents |
| Local 16-role orchestrator | `UnifiedField/LocalOrchestrator/orchestrator.cjs`; `README.md` | Bounded role calls through local or explicitly configured provider adapters | Role prompts do not equal independent model processes; real host/model health needs local evidence |
| 16-role GitHub diagnostic | `.github/workflows/unified-field-role-execution.yml` | Hosted Ollama container and one-at-a-time role DAG execution | A model-run attempt, not a persistent worker service; quality gate may ABSTAIN |
| Cloud Agent Hive | `.github/workflows/cloud-agent-hive.yml`; `UnifiedField/AgentHive/cloud-hive-runner.cjs` | PeerLink execution behind explicit approval input and protected environment | Not authorized or launched in this work; secrets/tailnet access are not used |
| 72-worker validation | `.github/workflows/github-72-worker-swarm.yml` | 72 repository-validation matrix shards | Static CI shards, not model workers; intentionally not launched |
| Commander local workers | `Commander/server.cjs`; `Commander/workers.json` | Allowlisted repository-local `.cjs` process spawn | Does not dispatch GitHub Actions or create GPT sessions |

## Authority and verification inventory

| Authority surface | Existing control | Remaining limitation |
|---|---|---|
| LocalOrchestrator approval | Task-bound approval evidence reverified against task ID and goal hash before execution; fail-closed when verifier unavailable | Host key provisioning, Windows ACLs, startup, and real local end-to-end verification remain separate acceptance tests |
| Ed25519 approval broker | `UnifiedField/FieldCore/ed25519-approval-broker.cjs` and `approval-cli.cjs`; private key intended to remain outside repository | Key custody and actual host-side signing ceremony are not proven by source alone |
| Commander pairing | Random per-process bearer token, loopback bind, Host/Origin checks | Approval decision handler accepts actor label `Zach`; a caller-supplied label is not cryptographic identity. Do not treat it as an owner signature |
| GitHub Dots workflow | `contents: read`, bounded jobs, no model-provider secrets in service-arm workflow | GitHub workflow/run identity is not an agent identity or task-scoped capability |
| Cloud Hive | Separate boolean approval input and protected `production` environment | Must remain unlaunched absent explicit task-level approval; workflow inputs alone are not the complete trusted identity system |
| Verification | Deterministic test commands, result artifacts, SHA-256 result digests and hash-chained aggregate | Hashes prove byte consistency only when the expected digest is trusted; semantic correctness still needs independent tests/review |

## Dots service-arm evidence contract

Every arm result should bind:
- repository, full ref, branch, full commit SHA, workflow run ID, attempt, workflow, and job;
- arm ID, explicit `PASS` / `FAIL` / `ABSTAIN`, exact command, exit code, test counts, and bounded stdout/stderr;
- execution class (`ephemeral_ci_job`) and whether model inference occurred;
- a digest in the aggregate ledger.

The aggregate must reject missing or duplicate arms, unknown statuses, malformed
test counts, contradictory PASS claims, missing ABSTAIN reasons, and mixed
commit/run provenance. Aggregate status is `FAIL` if any arm fails, otherwise
`ABSTAIN` if any arm abstains, otherwise `PASS`. A green GitHub workflow
means the jobs and artifact aggregation completed; it is not a claim that every
arm passed its substantive quality gate.

## Recommended next engineering gates

1. Complete source inventory for all browser storage callsites and every SQLite
   schema; add FTS5 only after a measured keyword-retrieval gap is demonstrated.
2. Add one versioned identity/capability issuer with short-lived, task-bound,
   audience/scope/expiry caveats. Models never mint or widen their own authority.
3. Keep owner approval cryptographically separate from worker output and from
   UI labels. Define revocation and replay behavior before adopting macaroons.
4. Make deterministic verification authoritative for hashes, signatures,
   schemas, permissions, test evidence, and final state. A verifier model may
   add semantic review but cannot prove execution.
5. Keep GitHub workers bounded, least-privilege, artifact-backed, and explicitly
   classified as CI jobs. Do not scale the 72-worker matrix or Cloud Hive as a
   substitute for a tested task/capability plane.

## Verification status

- Source inventory: read-only GitHub inspection at the evidence baseline above.
- Changes in this branch: Dots result-contract validation, provenance binding,
  truthful aggregate outcome, workflow summary, and this map.
- Local tests: not run by this source inventory.
- CI: must run against the final branch commit before any implementation claim
  is marked VERIFIED.
