# PostgreSQL-backed swarm integration harness

Disposable, zero-cloud-cost PostgreSQL 16 harness for the actual Supabase migration SQL. It does not connect to a user Supabase project and does not deploy or persist data.

## Run

Requirements: Docker Engine and Docker Compose v2.

From this directory:

```sh
sh ./run-integration.sh
```

The runner starts a disposable Postgres container with a tmpfs data directory, creates local-only Supabase role names, applies migrations in strict order:

1. `/migrations/001_receipts.sql`
2. `/migrations/002_swarm_control_plane_v2.sql`

It then runs the SQL RPC integration suite and starts two independent `psql` clients concurrently against one queued task. The suite covers heartbeat sequence/upsert, live claim, receipt-link idempotency, task completion, stale lease reclaim, rejection of stale fencing tokens and stale receipt links, monotonic re-claim epoch, named Dots inference admission/record/completion, and a two-worker single-task claim race.

The container is removed (including its tmpfs data) on exit. The container uses trust authentication only inside its isolated, disposable network; no credential is configured or stored.

## Evidence boundary

A successful run proves the migrations and RPCs behaved on that local PostgreSQL 16 instance for these cases. It does not prove Supabase-specific RLS behavior, Cloudflare integration, ZDH availability, provider inference, or production load. The runner requires Docker; if Docker is unavailable, use the repository's mock suite and static checks but report PostgreSQL execution as NOT RUN.
