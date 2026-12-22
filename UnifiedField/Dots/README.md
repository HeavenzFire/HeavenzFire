# HeavenzFire Dots — Core v0.3

HeavenzFire Dots is the proposed persistent, self-hosted agent supervisor for the HeavenzFire hybrid system. This increment provides a local durable task core, authenticated loopback API, and an opt-in PeerLink inference worker. It is **not yet a general-purpose autonomous tool executor**.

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
- Explicit approval before tasks enter the runnable queue.
- `runAt` scheduling using Unix epoch milliseconds.
- Leased task claims with monotonically increasing fencing generations, expiry/requeue, and lease-generation-checked completion/failure.
- Worker capability filtering, so a specialist adapter claims only its declared task types.
- Cancellation for non-running tasks; cancellation is refused for leased tasks until cooperative worker-stop semantics exist.
- Node.js built-ins only; no external network calls, analytics, telemetry, or hosted dependency in the core.

`dots-server.cjs` and `dots.cjs` provide:

- A loopback-only HTTP API (default `127.0.0.1:18799`).
- A required bearer token of at least 32 characters from `HF_DOTS_TOKEN`.
- An unauthenticated `GET /health` that reports process liveness only.
- Authenticated task create/list/approve/cancel, lease claim, completion/failure, and status routes.
- Bounded 64 KiB request bodies, bounded JSON request parsing, and no-store responses.
- A local journal path override through `HF_DOTS_JOURNAL`.

`dots-peerlink-worker.cjs` is an opt-in adapter:

- Disabled unless `HF_DOTS_PEERLINK_WORKER=true`.
- Claims only approved `inference` tasks; other task types remain queued.
- Calls the existing `PeerLink/peerlink-client.cjs` adapter and sends requests only to the configured PeerLink URL.
- Uses a 240-second inference timeout under a 300-second lease.
- Records failure honestly; it never converts a missing/invalid inference result into success.

## Run locally

Generate a Dots API token in a protected local shell; do not commit it or paste it into chat.

PowerShell:

```powershell
$env:HF_DOTS_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
node UnifiedField/Dots/dots.cjs
```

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
| POST | `/v1/tasks/{id}/approve` | Record explicit operator approval |
| POST | `/v1/tasks/{id}/cancel` | Cancel a nonterminal, non-leased task |
| POST | `/v1/leases/claim` | Claim the next due approved task; optional `types` narrows worker capabilities |
| POST | `/v1/tasks/{id}/complete` | Complete a task held by the caller's worker ID and lease generation |
| POST | `/v1/tasks/{id}/fail` | Fail a task held by the caller's worker ID and lease generation |

The API does not execute task payloads. The opt-in PeerLink adapter processes only inference tasks; LocalOrchestrator and workstation actions are not yet wired to Dots.

## Run tests

```sh
node --test UnifiedField/Dots/dots-core.test.cjs UnifiedField/Dots/dots-server.test.cjs UnifiedField/Dots/dots-peerlink-worker.test.cjs
```

The focused GitHub Actions workflow is `.github/workflows/heavenzfire-dots.yml` and runs Node 22 syntax and test checks on matching feature-branch pushes and pull requests.

## Security and evidence boundaries

- Approval metadata in v0.3 is an operator assertion protected by possession of the local bearer token, **not a cryptographic identity proof**. Production adapters must require the existing trusted-approval/DPAPI or equivalent independently validated approval path before dispatching side effects.
- The API must remain loopback-only. Do not expose port 18799 directly to a LAN or the public internet. A local bearer token is not a substitute for OS account isolation.
- Run exactly one Dots process against a journal file; multi-process journal locking is not implemented.
- Lease generations fence stale workers from reporting completion after a task is reclaimed. They do not stop stale work already running outside Dots; adapters must be idempotent and enforce fencing at the side-effect boundary.
- The journal is hash-chained, not digitally signed. A local attacker able to rewrite the entire journal can recompute the chain; use signed checkpoints or independent anchoring before claiming tamper-proof custody.
- Journal records are append-only in this increment. Logical task cancellation does not erase historical events. Retention, compaction, encrypted-at-rest storage, and user-directed memory deletion require a separately reviewed design.
- The PeerLink worker is opt-in and sends only approved inference payloads to the explicitly configured PeerLink URL. No GitHub writes, shell execution, browser actions, spending, outreach, publication, credential access, or destructive operation is implemented.
- Scheduled work is due-time eligible, not a real-time guarantee. A supervisor must be running and a worker must poll `claimNext` for work to start.
- `GET /health` is process liveness only; it does not prove the journal, worker, model, or dependent services are healthy.
- This module does not prove worker isolation, machine availability, model quality, or real-world task completion.

## Next increments

1. Add a narrow LocalOrchestrator adapter with capability allowlists and bounded concurrency.
2. Bind side-effecting capabilities to cryptographically verifiable, task-digest-scoped, expiring human approvals; implement owner-only pause/kill control and exercise it.
3. Add explicit-consent memory records with retention and deletion semantics that do not confuse tombstones with physical erasure.
4. Add an independent verifier that checks journal records, source commit, test outputs, CI runs, and worker evidence.
5. Add a dashboard only after the service API and threat model stabilize.

## Verification status

The local unit tests cover task lifecycle, approval gating, due-time scheduling, idempotency, lease ownership/expiry/fencing, recovery, journal tamper detection, loopback binding, API authentication, bounded request parsing, and the PeerLink adapter using an injected test double. They do not prove production deployment, real PeerLink connectivity, multi-machine behavior, cryptographic approval identity, OS isolation, or independent verification.
