# Durable swarm control-plane v2 (branch artifact)

## Components
- `supabase/migrations/002_swarm_control_plane_v2.sql`: durable workers, tasks, leases, heartbeats, named inference counters, receipt links, a durable singleton inference-admission slot, RLS, and RPCs.
- `edge/src/index.ts`: adds authenticated `/v1/swarm/*` routes to the existing `heavenzfire-mcp` Worker while retaining `/v1/receipts` and `/v1/receipts/head`.
- `durable-swarm.mock.cjs`: deterministic in-memory contract model; not a database emulator.
- `zdh-swarm-daemon.cjs`: single-loop service worker that registers, heartbeats, and flushes receipts sequentially. It does not execute model inference or claim Dots tasks. `SWARM_DRY_RUN=1` simulates registration/heartbeat and counts receipt hash fields with valid 64-character lowercase hex shape without network calls or file moves; this is not full receipt verification; add `--once` to exit after one dry-run cycle.
- Windows Task Scheduler and Linux systemd definitions are templates only.

## API routes
- POST `/v1/swarm/workers/register`
- POST `/v1/swarm/workers/heartbeat`
- POST `/v1/swarm/tasks`
- POST `/v1/swarm/tasks/claim`
- POST `/v1/swarm/tasks/complete`
- POST `/v1/swarm/inference/begin` and `/v1/swarm/inference/abort` (durable concurrency-one admission)\n- POST `/v1/swarm/inference/record`
- POST `/v1/swarm/receipts/link`
- POST `/v1/swarm/reclaim`

Every swarm route uses the existing bearer token and a per-isolate in-memory rate limiter. This is a local abuse guard, not a globally consistent rate limit; configure Cloudflare edge/WAF rate limiting before public exposure. The Supabase service-role key remains a Worker secret and is never placed in source.

## Apply / deploy boundary
Nothing here has been applied to Supabase, deployed to Cloudflare, installed on ZDH, or started. Migration execution and deployment require explicit approval and environment-specific verification. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `VORTEX_EDGE_TOKEN` as Worker environment values/secrets outside the repository.

## ZDH daemon
Set `VORTEX_EDGE_TOKEN`, optional `SWARM_EDGE_URL`, and optional `VORTEX_OUTBOX_DIR` in the service account environment. It runs one sequential loop, so receipt flush concurrency is one. Successfully acknowledged outbox files are moved to a sibling `sent` folder, not discarded.

Dry-run on Windows PowerShell: `$env:SWARM_DRY_RUN='1'; node .\\zdh-swarm-daemon.cjs --once`. Dry-run does not require an edge token and does not create the sent directory or move outbox files. Review the JSON summary before any separately authorized live operation.

Windows installer: `install-zdh-swarm-task.ps1` registers an AtStartup task with IgnoreNew and restart settings; it deliberately does not start the task.
Linux unit: `heavenzfire-swarm-outbox.service`; review paths/user and install manually.

## Branch-local verification
From the repository root on Node.js 22.16 or newer:
```sh
node --experimental-strip-types --test edge/test/swarm-routes.test.mjs
node --test services/swarm-control-plane/zdh-swarm-daemon.test.cjs services/swarm-control-plane/zdh-swarm-daemon.dry-run.test.cjs
node --test services/swarm-control-plane/durable-swarm.mock.test.cjs
node --check services/swarm-control-plane/zdh-swarm-daemon.cjs
```
The Worker tests mock the Supabase REST boundary; they do not call a live ledger. The daemon dry-run test asserts zero fetch calls and no outbox mutation. These tests are not a production readiness signal.
