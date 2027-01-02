# Supabase ledger mirror (design only; not deployed)

## Responsibility split

1. **ZDH local ledger is authoritative.** While offline, jobs and provider receipts
   are appended locally. A durable local outbox records sync intent. Never block
   inference on Supabase availability.
2. **Supabase Postgres is the optional online mirror.** Sync completed job
   metadata and redacted inference receipts using stable IDs and idempotency
   keys. It is not the job dispatcher, inference engine, or sole evidence store.
3. **Cloudflare Worker is the small edge/API front door.** Authentication,
   request validation, rate limiting, and narrow status routes belong there.
   Do not duplicate the same ledger in D1/KV.
4. **GitHub Actions artifacts/checks remain CI evidence.** They are not replaced
   by Supabase. ZDH remains concurrency=1 with the existing RAM admission gate.

## What Supabase earns

- **Postgres:** relational job and inference-receipt mirror, queryable across
  sessions and devices; portable SQL and constraints are useful here.
- **Auth:** defer until multi-user/browser identity is actually needed. If
  enabled, use Auth JWT identity and RLS; do not treat an API key as a user.
- **Realtime:** defer. Poll the small status endpoint first; add realtime only
  if measured UI latency or polling load justifies it.
- **Storage:** defer. Store only hashes and metadata in Postgres; keep large
  artifacts in GitHub Actions artifacts or the existing local evidence store.
- **Edge Functions:** defer. Cloudflare Worker already owns the edge boundary;
  do not create a second competing API/runtime. A future server-side sync
  adapter may justify a function only if it is not duplicating Worker duties.

## Offline/online fast-switch

- **offline:** execute locally; append job and actual provider receipt to ZDH
  local ledger; queue an idempotent metadata-only sync item.
- **online:** edge may read mirrored status; ZDH still performs local inference.
- **hybrid:** local execution continues regardless of WAN/Supabase state; sync
  replays by stable IDs, local_job_id, idempotency_key, and receipt IDs.
- Supabase timeout, pause, quota restriction, or auth outage must degrade to
  local-only operation. Never reclassify a queued or simulated event as running
  or actual inference.

## Schema

The migration defines:
- hf_jobs: owner-scoped job metadata and lifecycle timestamps.
- hf_inference_receipts: append-only receipt metadata, provider/model,
  actual-vs-simulated classification, duration, byte count, and hashes.
- Unique idempotency constraints prevent duplicate mirror rows.
- RLS permits authenticated users to read only their own rows.
- Browser roles receive no write policies; only a trusted server-side sync
  component may write using a server-held secret key after authorization.

No prompt, raw model output, credentials, arbitrary JSON payload, or secret is
stored. The migration is source-only until separately reviewed and explicitly
applied to the connected project.

## Free-tier reality

Supabase Free currently lists 500 MB database per project, 5 GB egress,
5 GB cached egress, 1 GB file storage, 50,000 monthly active users,
500,000 Edge Function invocations, 2 million Realtime messages, and 200
peak Realtime connections. It allows two active free projects. Low-activity
projects can pause after about seven days; restoration is manual. Free has no
automatic database backups or point-in-time recovery. Treat the cloud mirror
as disposable/rebuildable from local evidence and never as the only copy.

Do not add paid resources, custom domains, branching, PITR, or paid compute.
Do not rely on periodic synthetic traffic as a guarantee against pausing.

## Security

- RLS is enabled on both tables. The authenticated role has SELECT only and
  owner-scoped policies. No browser write policy exists.
- Supabase secret/service-role keys bypass RLS. They must never appear in
  browser code, bundled clients, this public repository, logs, chat, or URLs.
- The future server adapter must validate the caller, enforce owner mapping,
  accept only the schema fields, reject replay/duplicate IDs, and write
  redacted receipt metadata. No generic SQL, shell, or arbitrary tool route.
- Public repository workflows must never run fork PR code on ZDH. The public
  repository remains fail-closed for self-hosted execution.
- No Supabase project mutation, migration application, auth configuration,
  storage bucket, edge function, secret, or Cloudflare change is performed here.

## Local validation

Review the SQL and run it against a disposable local Supabase/Postgres instance
only when one is available. CI should lint/parse the migration and test RLS
behavior with non-secret fixtures. Do not claim hosted-project validation from
static tests.
