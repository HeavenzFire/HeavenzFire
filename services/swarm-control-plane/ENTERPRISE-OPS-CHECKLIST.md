# HeavenzFire Swarm Control Plane — Operations Gate Checklist

This checklist is an activation control, not evidence that any production component is live.

## A. Change control
- [ ] Confirm the exact PR and commit SHA under review.
- [ ] Keep PR draft until code review and all required gates pass.
- [ ] Require Zachary's explicit approval on the specific PR before any merge.
- [ ] Require separate explicit approval before Supabase migration application or Cloudflare deployment.
- [ ] No production secrets in Git, logs, test fixtures, screenshots, or issue comments.
- [ ] Record operator, UTC timestamp, artifact SHA, and approval reference for every privileged action.

## B. PostgreSQL / Supabase
- [ ] Execute migration 001 then 002 against disposable PostgreSQL 16; retain full test output.
- [ ] Verify function signatures, transaction rollback, row locking with SKIP LOCKED, unique constraints, and lease epoch monotonicity.
- [ ] Run concurrent two-worker/one-task claim race repeatedly; exactly one lease winner per task.
- [ ] Verify stale lease reclaim, old-fence completion rejection, stale receipt-link rejection, and idempotent same-hash receipt link.
- [ ] Verify Dots named-brain inference admission, slot release, duplicate event handling, and concurrency ceiling of one.
- [ ] Test as anon, authenticated, and service_role; confirm RLS and grants deny unauthorized access.
- [ ] Validate backup/restore and migration rollback/recovery plan before production.
- [ ] Apply only to the explicitly approved Supabase project after separate authorization.

## C. Cloudflare Worker
- [ ] Run Worker route tests and TypeScript checks against the exact reviewed SHA.
- [ ] Verify bearer authentication, body-size limit, error mapping, and existing /v1/health, /v1/receipts, /v1/receipts/head contracts.
- [ ] Replace per-isolate in-memory rate limiting with Cloudflare platform-level/global rate limiting before public exposure.
- [ ] Configure secrets through Cloudflare secret bindings; never commit values.
- [ ] Confirm Supabase service-role key is server-side only and restricted to required RPC surface.
- [ ] Test timeout, retry, duplicate submission, 429, 409, and ledger outage behavior.
- [ ] Deploy only after separate explicit authorization and verify route health/readback.

## D. ZDH daemon / host operations
- [ ] Run dry-run harness first; confirm zero outbound network calls and no outbox mutation.
- [ ] Verify dedicated least-privilege service identity and explicit writable outbox/sent directories.
- [ ] Confirm one daemon instance, bounded restart policy, heartbeat TTL, and clock synchronization.
- [ ] Confirm outbox file schema, hash verification, atomic archive behavior, disk quota, and retry/backoff.
- [ ] Ensure no inference or Dots task claim is attributed to this service-kind daemon.
- [ ] Install/start only after separate explicit authorization; verify stop/revoke procedure.

## E. Observability, security, and incident response
- [ ] Track worker registration, heartbeat age, task queue age, lease expiry/reclaim, inference event IDs, receipt hashes, and error class.
- [ ] Do not log bearer tokens, service-role keys, raw prompts, or full receipt payloads.
- [ ] Define retention, rotation, alert thresholds, and operator ownership before activation.
- [ ] Test worker disable/revoke, token rotation, stale lease fencing, and emergency stop.
- [ ] Preserve immutable evidence for each accepted receipt and inference event.
- [ ] Document incident escalation and recovery owner.

## F. Capacity and readiness claims
- [ ] Distinguish logical worker rows from connected hosts, active processes, admitted inference, and completed inference.
- [ ] Count inference only from accepted named-brain events under the current lease fence.
- [ ] Verify actual hardware memory/CPU and concurrency limits on ZDH before capacity claims.
- [ ] Do not extrapolate mock benchmarks to PostgreSQL, Cloudflare, or a 10,000-agent live fleet.

## Current gate status (branch-only review)
- PostgreSQL migration execution: NOT RUN in current sandbox (no postgres, psql, Docker, Podman; npm registry DNS unavailable).
- Cloudflare deployment: NOT AUTHORIZED / NOT RUN.
- Supabase migration application: NOT AUTHORIZED / NOT RUN.
- ZDH installation or daemon start: NOT AUTHORIZED / NOT RUN.
- First authenticated production receipt: NOT PROVEN.
