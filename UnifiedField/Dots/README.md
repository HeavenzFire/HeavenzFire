# HeavenzFire Dots — Hybrid Supervisor v0.4

HeavenzFire Dots is the self-hosted, hybrid supervisor for the HeavenzFire system. Its authority, durable journal, owner key, and admission controls remain on the user's workstation. It can selectively coordinate local services and explicitly enabled online peers through narrow adapters. It is **not a general-purpose autonomous tool executor** and does not create cloud copies of private memory or telemetry.

## Existing system integration

- **PeerLink** remains the authenticated transport and bounded inference-worker queue.
- **LocalOrchestrator** remains the specialist/DAG execution engine.
- **HeavenzFire MCP** remains the controlled workstation interface.
- **Dots Core** adds durable scheduled work, explicit task approval, worker leases, and an integrity-checked local event journal.
- **Muse / independent verifier** remains outside the core's self-attestation path.

Dots should call existing subsystems through narrow adapters. It must not duplicate PeerLink transport, bypass LocalOrchestrator admission controls, or turn an inference worker into a privileged workstation process.

## Current implementation

`dots-core.cjs` provides:

- Local append-only JSONL journal with SHA-256 hash chaining and fsync per event.
- Fail-closed replay on malformed records, sequence gaps, or hash mismatch.
- Task creation with bounded JSON payloads and idempotency keys.
- Explicit Ed25519 owner-signed approval before tasks enter the runnable queue. Each approval signs a canonical payload containing the task ID, digest of the task's immutable fields, operator label, reason, and short expiry window.
- Ed25519 owner-signed pause/resume controls with a persisted run-state event and replay protection. Paused Dots refuses new leases.
- `runAt` scheduling using Unix epoch milliseconds.
- Leased task claims with monotonically increasing fencing generations, expiry/requeue, and lease-generation-checked completion/failure.
- Worker capability filtering, so a specialist adapter claims only its declared task types.
- Owner/API cancellation applies to non-leased tasks. An in-flight worker can acknowledge cooperative cancellation only with its current worker ID and fenced lease generation; stale workers cannot cancel a reassigned task. Cancellation is journaled as a terminal state.
- Node.js built-ins only; no external network calls, analytics, telemetry, or hosted dependency in the core.

`dots-server.cjs` and `dots.cjs` provide:

- A loopback-only HTTP API (default `127.0.0.1:18799`).
- A required bearer token of at least 32 characters from `HF_DOTS_TOKEN`.
- A required owner public-key PEM configured with `HF_DOTS_OWNER_PUBLIC_KEY_FILE`.
- An unauthenticated `GET /health` that reports process liveness only.
- Authenticated task create/list/approve/cancel, lease claim, completion/failure, signed owner run-state control, and status routes.
- Bounded 64 KiB request bodies, bounded JSON request parsing, and no-store responses.
- A local journal path override through `HF_DOTS_JOURNAL`.

`dots-service-watchdog.cjs` is a read-only, injected-probe supervisor module. It validates service dependencies, records latency/capacity/error signals, reports healthy/degraded/down/unknown states with ternary admission guidance, and can create approval-pending maintenance proposals. It does not start its own polling loop or perform remediation. See `UNIFIED-FIELD-SWARM.md` for the integration boundary and remaining gates.

`dots-peerlink-worker.cjs` is an opt-in adapter:

- Disabled unless `HF_DOTS_PEERLINK_WORKER=true`.
- Claims only approved `inference` tasks; other task types remain queued.
- Calls the existing `PeerLink/peerlink-client.cjs` adapter and sends requests only to the configured PeerLink URL.
- Uses a 240-second inference timeout under a 300-second lease.
- Records failure honestly; it never converts a missing/invalid inference result into success.

## Run locally

Generate an Ed25519 owner keypair and API token on the workstation. Keep the private key and API token local; never commit, upload, or paste either into chat.

PowerShell (first run):

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'HeavenzFire\\Dots\\owner-keys'
node UnifiedField/Dots/dots-owner.cjs keygen $keys
$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE = Join-Path $keys 'dots-owner-ed25519-public.pem'
$env:HF_DOTS_OWNER_PRIVATE_KEY_FILE = Join-Path $keys 'dots-owner-ed25519-private.pem'
$env:HF_DOTS_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
node UnifiedField/Dots/dots.cjs
```

In a second local PowerShell terminal, set the same three environment variables and use the owner client:

```powershell
node UnifiedField/Dots/dots-owner.cjs approve <task-id> 'Reason for this exact task'
node UnifiedField/Dots/dots-owner.cjs pause 'Stop admitting new work'
node UnifiedField/Dots/dots-owner.cjs resume 'Resume after owner review'
```

The owner client only connects to a loopback HTTP address. The private key is read locally for signing and is never sent to Dots; only short-lived Ed25519 signatures are sent. Key generation defaults to `%USERPROFILE%\\.heavenzfire\\dots-keys`, rejects paths inside the repository (including symlink-resolved paths), and warns that Windows ACLs must be checked manually.

The default journal is `UnifiedField/Dots/state/dots-events.jsonl`. Override it with `HF_DOTS_JOURNAL`. Optional bind settings are `HF_DOTS_HOST` (loopback only) and `HF_DOTS_PORT` (default `18799`).

To enable the PeerLink inference worker in the same Dots process, explicitly set `HF_DOTS_PEERLINK_WORKER=true` and configure `HF_PEERLINK_URL`, `HF_PEERLINK_TOKEN`, and optionally `HF_DOTS_WORKER_ID`. The worker is off by default. On shutdown it finishes or times out its in-flight inference before exiting; it does not claim to interrupt remote work.

## API routes

All routes except `GET /health` require `Authorization: Bearer $HF_DOTS_TOKEN`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | Process liveness only |
| GET | `/v1/status` | Task counts and journal head |
| GET | `/v1/tasks` | List task records |
| POST | `/v1/tasks` | Create an approval-pending task |
| POST | `/v1/tasks/{id}/approve` | Verify and record task-digest-bound Ed25519 owner approval |
| POST | `/v1/control/run-state` | Verify signed owner pause/resume command; persisted and replay-protected |
| POST | `/v1/tasks/{id}/cancel` | Cancel a nonterminal, non-leased task |
| POST | `/v1/leases/claim` | Claim the next due approved task; optional `types` narrows worker capabilities |
| POST | `/v1/tasks/{id}/complete` | Complete a task held by the caller's worker ID and lease generation |
| POST | `/v1/tasks/{id}/fail` | Fail a task held by the caller's worker ID and lease generation |

The Dots HTTP API does not execute arbitrary task payloads. The opt-in PeerLink inference worker remains limited to approved inference tasks. The separate Dots-to-LocalOrchestrator adapter can create an idempotent proposal; after a second, independent LocalOrchestrator owner approval, its explicit execution method can invoke the configured sixteen-role dependency DAG. The orchestrator must be configured with the authenticated PeerLink provider and dependency-DAG execution mode for PeerLink-backed role execution.

## Run tests

```sh
node --test UnifiedField/Dots/dots-owner.test.cjs UnifiedField/Dots/dots-core.test.cjs UnifiedField/Dots/dots-server.test.cjs UnifiedField/Dots/dots-peerlink-worker.test.cjs UnifiedField/Dots/dots-service-watchdog.test.cjs UnifiedField/Dots/dots-orchestrator-adapter.test.cjs UnifiedField/Dots/dots-workstation-rollback-drill.test.cjs
```

The focused GitHub Actions workflow is `.github/workflows/heavenzfire-dots.yml` and runs Node 22 syntax and test checks on matching feature-branch pushes and pull requests.

## Security and evidence boundaries

- Ed25519 signatures prove possession of the configured owner private key, not a person's real-world identity. The private key is not stored by Dots. Protect it with OS ACLs and offline backup. The API bearer token alone cannot approve tasks or change run state.
- The API must remain loopback-only. Do not expose port 18799 directly to a LAN or the public internet. A local bearer token is not a substitute for OS account isolation.
- Owner signatures expire within 15 minutes; the helper defaults to 60 seconds. Queued approvals expire before lease admission and require a fresh owner signature. Owner pause is an **admission kill switch**: it prevents new leases but does not terminate already-running inference or remote work. A caller AbortSignal can cooperatively cancel active local worker/DAG calls; Dots records cancellation only when the current fenced worker acknowledges it. This does not prove a remote peer stopped computing.
- Run exactly one Dots process against a journal file; multi-process journal locking is not implemented.
- Lease generations fence stale workers from reporting completion after a task is reclaimed. They do not stop stale work already running outside Dots; adapters must be idempotent and enforce fencing at the side-effect boundary.
- The journal is hash-chained, not digitally signed. A local attacker able to rewrite the entire journal can recompute the chain; use signed checkpoints or independent anchoring before claiming tamper-proof custody.
- Journal records are append-only in this increment. Logical task cancellation does not erase historical events. Retention, compaction, encrypted-at-rest storage, and user-directed memory deletion require a separately reviewed design.
- The PeerLink worker is opt-in and sends only approved inference payloads to the explicitly configured PeerLink URL. No GitHub writes, shell execution, browser actions, spending, outreach, publication, credential access, or destructive operation is implemented.
- Scheduled work is due-time eligible, not a real-time guarantee. A supervisor must be running and a worker must poll `claimNext` for work to start.
- `GET /health` is process liveness only; it does not prove the journal, worker, model, or dependent services are healthy.
- This module does not prove worker isolation, machine availability, model quality, or real-world task completion.

## Next increments

1. Bind watchdog probes to measured local service health and process-isolation evidence; do not infer service health from process liveness alone.
2. Extend signed approvals to each future side-effect capability and require independent verification at the adapter boundary.
3. Add explicit-consent memory records with retention and deletion semantics that do not confuse tombstones with physical erasure.
4. Complete independent verification of journal records, source commit, test outputs, CI runs, and worker evidence.
5. Add a dashboard only after the service API and threat model stabilize.

## Verification status

The local unit tests cover task lifecycle, approval gating, due-time scheduling, idempotency, lease ownership/expiry/fencing, recovery, journal tamper detection, loopback binding, API authentication, bounded request parsing, and the PeerLink adapter using an injected test double. They do not prove production deployment, real PeerLink connectivity, multi-machine behavior, real-world identity, OS isolation, or independent verification. Ed25519 approval/control paths are exercised with generated ephemeral test keys; production owner key custody and Windows ACLs still require workstation verification.

## Unified Field adapter and release rollback

```js
const { createDotsOrchestratorAdapter } = require('./dots-orchestrator-adapter.cjs');
const adapter = createDotsOrchestratorAdapter({
  core: dotsCore,
  orchestratorUrl: 'http://127.0.0.1:18797',
  token: process.env.HF_ORCHESTRATOR_BEARER_TOKEN
});
```

The adapter is deliberately narrow:

- It accepts only Dots tasks already approved with the Dots owner signature.
- It creates an idempotent proposal in the existing 16-role LocalOrchestrator; it never approves a proposal.
- A separate LocalOrchestrator owner approval is required before either worker-lease enqueue or explicit DAG execution.
- `executeApprovedProposal(id, { signal, timeoutMs })` invokes the existing `POST /api/tasks/{id}/run` endpoint only after rechecking both approvals, the Dots task, and the exact allowlisted proposal payload. It reports the role-DAG execution model and structural counts; model output remains unverified until independent review.
- For PeerLink-backed execution, configure the LocalOrchestrator with `HF_ORCHESTRATOR_PROVIDER=peerlink`, `HF_ORCHESTRATOR_EXECUTION_MODEL=dependency-dag`, and its existing local PeerLink endpoint/token. The adapter itself accepts only authenticated HTTP loopback to LocalOrchestrator.
- Caller cancellation closes the local run request; LocalOrchestrator propagates the abort signal into active DAG role calls, including PeerLink requests. It discards late model output after cancellation; cancellation is not proof that a remote peer stopped its computation.
- Capabilities are derived from the Dots task type, never caller-supplied. Task context is allowlisted (`goal`, `question`, `context`, `criteria`); arbitrary metadata is not forwarded.
- The adapter exposes no shell, filesystem, browser, public, payment, deploy, delete, or arbitrary-tool capability and performs no autonomous remediation or public-service exposure.

```js
const { createReleaseRollback } = require('./dots-release-rollback.cjs');
const rollback = createReleaseRollback({ snapshot, restore, verify, snapshotPath: 'state/release-baseline.json' });
await rollback.captureKnownGood('pre-private-alpha');
// After a controlled candidate change, rollback restores and hash-verifies that baseline.
await rollback.rollback();
```

The rollback helper is an injectable, hash-verified primitive. When `snapshotPath` is configured, it persists a mode-0600 baseline and verifies its digest after process reconstruction before restoring. `node UnifiedField/Dots/dots-workstation-rollback-drill.cjs` runs an isolated temporary-filesystem fixture drill and writes a verification report there. It does not exercise a real Windows service rollback and does not modify or claim to roll back the live orchestrator, PeerLink service, Windows service configuration, or production data. The consolidated `unified-field-release-gates.yml` workflow runs syntax/contracts and the Dots, orchestrator, lease, PeerLink, approval, resilience, security, and rollback suites. Gates 1–5 are code/test evidence only; independent verification and workstation key custody remain separate release gates.
