# HeavenzFire 10,000 logical-worker swarm plan

## Scope and terminology

10,000 logical worker identities are not 10,000 concurrent model executions.

- Dots workers are named model-backed reasoning identities. Count an inference only when a completed call is linked to worker, named brain, provider, model, task lease, token counts, unique event ID, and output digest.
- Service workers perform deterministic routing, queue, heartbeat, validation, artifact, and metrics work. They contribute zero model inference calls.
- Registration is not liveness. Heartbeat is not task execution. A lease is not completed work. Completed work is not a green receipt.
- ZDH remains an 8 GB local execution lane with concurrency one.

## Target topology

1. Control plane: authenticated API, worker registry, task admission, idempotency, lease generation/fencing, shard routing, quotas, cancellation, and human approval.
2. Logical registry: stable IDs, worker kind, role, backend, brain, capabilities, shard, status, heartbeat freshness, task lease, and evidence pointers.
3. Service plane: edge/service workers for routing, queue mediation, validation, rate limiting, heartbeat collection, and telemetry. Deployment is a separate authorization gate.
4. Dots plane: named model workers. ZDH Ollama is one local inference lane; only one local inference may execute at a time.
5. Durable data plane: Supabase task/lease/receipt ledger with transactional claims, RLS, append-only events, and server-only service-role access.
6. Evidence plane: task envelopes, inference events, output hashes, test artifacts, VORTEX receipts, and task/worker/receipt linkage.
7. Operator plane: registered, fresh, running, stale, blocked, queued, completed, and failed shown separately.

## Capacity math

- Target registry: 10,000 logical IDs across 64 deterministic shards; average 156.25 logical IDs per shard.
- ZDH local inference concurrency: 1; maximum simultaneous local inference calls: 1.
- At an illustrative 30 seconds per inference, a single lane has a theoretical ceiling of 2 calls/minute or 120/hour before overhead. This is arithmetic, not a throughput guarantee.
- At 60 seconds per inference, the arithmetic ceiling is 1 call/minute or 60/hour.
- Service workers scale separately within actual edge quotas, queue throughput, database connection budgets, and rate limits. No provider quota is assumed.
- Shard assignment uses stable hash(workerId) modulo shardCount. Production multi-host ownership additionally requires durable fencing and atomic lease claims.

## Lifecycle and truthful counters

- Worker states: registered, idle, running, stale, blocked, disabled.
- Task states: queued, leased, completed, failed, cancelled.
- Running requires fresh heartbeat plus a current task lease.
- Stale workers are not active. Expired leases return to queued only under bounded retry policy.
- Inference counters increment once per unique completed inference event, attributed to named brain/provider/model. Service workers never increment inference.
- A green receipt requires all acceptance checks and an acknowledged durable ledger write.

## Proof gates

| Gate | Required evidence | Does not prove |
|---|---|---|
| G0 first green receipt | ZDH real inference, verifier checks, deployed edge receipt route, Supabase transactional acknowledgement, hash-chain verification | Not implied by unit tests |
| G1 16 | 16 distinct logical identities, heartbeat/lease tests, concurrency-one inference, named-brain counters, recovery evidence | Not 16 concurrent local inferences |
| G2 144 | 144 logical identities, shard coverage, heartbeat expiry/recovery, task idempotency under deterministic simulation | Not 144 active model calls |
| G3 1,000 | 1,000 logical identities, authenticated shared registry, multi-shard load/chaos evidence, measured service-plane capacity | Not 1,000 simultaneous inferences |
| G4 10,000 | 10,000 logical identities with fresh heartbeat, 64+ shards, unique IDs, durable task/lease recovery, metrics and incident drill | Not production readiness merely because records exist |

Every gate must retain evidence with commit, environment, test version, and observation time. No gate is inferred from a plan or registration count alone.

## Enterprise readiness checklist

### Identity and access
- [ ] Per-worker identity; no shared bearer token across workers.
- [ ] Short-lived credentials, rotation, revocation, audience and scope binding.
- [ ] Operator MFA; separate read, dispatch, approve, and administer roles.
- [ ] Server-side authorization; browser clients never receive service-role keys.
- [ ] Signed registration and heartbeat or mutually authenticated transport.

### Supabase and data
- [ ] Apply migrations only through an approved change window.
- [ ] RLS enabled and tested on every exposed table.
- [ ] Deny anon/authenticated by default; service role only in trusted backend.
- [ ] Atomic lease claims and fencing generations prevent stale owners completing.
- [ ] Append-only audit events, retention, backup, restore, and PITR verification.
- [ ] Idempotency and uniqueness tested under concurrency.

### Edge and API
- [ ] Deploy receipt and worker routes separately from existing MCP endpoint.
- [ ] Preserve existing MCP URL and contract; no replacement or hostname takeover.
- [ ] Authentication, request signing, schema validation, and replay protection.
- [ ] Per-identity/IP/route rate limits, bounded payloads, and timeouts.
- [ ] Backpressure, queue limits, circuit breakers, and dead-letter handling.
- [ ] Origin restrictions and explicit CORS allowlist.

### Reliability and operations
- [ ] Correlated structured logs without secrets or raw private payloads.
- [ ] Queue age, heartbeat freshness, lease churn, inference latency, provider errors, token usage, and receipt latency metrics.
- [ ] SLOs, alert thresholds, dashboards, incident runbooks, and on-call ownership.
- [ ] Retry budgets, cancellation, idempotent replay, and chaos tests for worker loss, DB outage, edge timeout, duplicate delivery, clock skew, and stale leases.
- [ ] Backup restore drill, rollback plan, schema compatibility, and canary release.
- [ ] Load test at 1x and 2x target arrival rate with bounded resource use.
- [ ] Penetration review, dependency scan, secret scan, and threat-model sign-off.

## Current implementation boundary

The logical swarm controller is an in-process reference implementation. It has no durable store, authenticated network API, multi-process locking, distributed lease fencing, or Cloudflare/Supabase adapter. Tests prove only local domain invariants. It is not an enterprise production control plane.

The ZDH preflight is separate and has not been run on ZDH. Cloudflare receipt routes remain undeployed, the Supabase migration remains unapplied, and the first green receipt count remains zero.

## Delivery rule

Branch-only. No merge, deployment, spend, credentials, or claim of enterprise readiness until each corresponding proof gate is independently satisfied and explicitly authorized.
