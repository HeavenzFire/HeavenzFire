# Worker lease registry v1

Status: implemented in the local orchestrator branch; awaiting review and CI.
This is a single-host durable queue, not the distributed 1,000-worker backend.

## Storage and recovery

The orchestrator writes an append-only JSONL event log at
\`UnifiedField/LocalOrchestrator/data/worker-leases.jsonl\`.
\`HF_WORKER_LEASE_LOG_PATH\` can select another local path.

Every mutation is serialized by an exclusive filesystem lock and appended
with \`fsync\`. Events carry a sequence number, previous-event SHA-256 digest,
and their own SHA-256 digest. Startup/read replay rebuilds the worker/task
projection. An incomplete final line is preserved and causes reads to fail
closed; only an explicitly reviewed recovery procedure may truncate it. A
corrupt complete event or broken hash chain also fails closed. The hash chain detects accidental or
unauthorized edits but is not a signature and does not authenticate an
operator or remote host.

## Approval and task admission

1. Create a task with \`POST /api/tasks\`.
2. Obtain trusted, task-bound approval through \`POST /api/tasks/{id}/approve\`.
3. Enqueue that exact approved task with \`POST /api/worker-fleet/enqueue\`.
4. The enqueue route re-verifies the stored approval and binds the task ID,
   goal digest, capability requirements, priority, and retry budget.
5. A worker claims a task and receives a monotonically increasing per-task `fenceGeneration`; it must echo that generation on every heartbeat, completion, and failure.

No worker may self-approve or create an executable task through the fleet
queue. Role outputs and evidence references remain untrusted until separately
tested and reviewed.

## API

All endpoints are served by the existing loopback-only orchestrator.
When \`HF_ORCHESTRATOR_BEARER_TOKEN\` is configured, all \`/api/*\` requests
require that bearer token. Mutating worker-fleet endpoints fail closed if
the token is not configured. Production startup already requires the
orchestrator bearer token and approval HMAC key.

- \`GET /api/worker-fleet/snapshot\`
- \`POST /api/worker-fleet/register\`
  \`{ "workerId": "researcher-01", "role": "researcher", "backend": "local", "capabilities": ["read"] }\`
- \`POST /api/worker-fleet/heartbeat-worker\`
  \`{ "workerId": "researcher-01" }\`
- \`POST /api/worker-fleet/enqueue\`
  \`{ "taskId": "<approved task UUID>", "requiredCapabilities": ["read"], "priority": 0, "maxAttempts": 3 }\`
- \`POST /api/worker-fleet/claim\`
  \`{ "workerId": "researcher-01" }\`
- \`POST /api/worker-fleet/heartbeat\`
  \`{ "workerId": "researcher-01", "taskId": "<task UUID>", "leaseToken": "<secret>" }\`
- \`POST /api/worker-fleet/complete\`
  \`{ "workerId": "researcher-01", "taskId": "<task UUID>", "leaseToken": "<secret>", "outputSha256": "<64 hex chars>", "evidenceRef": "artifacts/run.json" }\`
- \`POST /api/worker-fleet/fail\`
  \`{ "workerId": "researcher-01", "taskId": "<task UUID>", "leaseToken": "<secret>", "reason": "bounded reason", "retryable": true }\`

Lease tokens are returned only to the claiming worker, stored only as SHA-256
digests, compared in constant time, and never included in snapshots. The
per-task fencing generation starts at 1 and increments on every successful
claim, including after expiry or retry. Heartbeat, completion, and failure
require an exact generation match as well as the lease token and worker ID;
stale generations are rejected. Evidence artifacts include the generation in
their record and filename so retries cannot overwrite a newer attempt's file.
This local registry fence protects registry transitions; any future shared
external side-effect store must independently enforce the same generation
atomically before accepting writes. Workers
must heartbeat while idle as well as while holding a lease. Default leases
last 30 seconds; default worker staleness is 90 seconds. Lease duration is
bounded to 1 second through 15 minutes; retry attempts are bounded to 10.

## Dashboard state meanings

- \`registeredWorkers\`: all stable worker identities ever registered.
- \`activeWorkers\`: workers holding a non-expired lease.
- \`idleWorkers\`: recently seen workers without a lease.
- \`offlineWorkers\`: workers whose last heartbeat is older than the staleness
  threshold.
- Task states are \`queued\`, \`leased\`, \`completed\`, or \`failed\`.
- Expired leases are requeued only while the attempt budget remains.

A role definition, registered identity, queued GitHub Actions job, or
candidate blueprint is not an active worker. Active means a current,
non-expired lease backed by a valid heartbeat.

## Not yet distributed

This implementation uses a local filesystem lock and event log. It is safe
for cooperating processes sharing that host and filesystem; it is not a
multi-host consensus protocol or cloud database. GitHub-hosted runners cannot
reach this loopback-only API. Do not expose the orchestrator directly to the
public internet or bind it to 0.0.0.0.

The next phase requires an authenticated HTTPS/Tailscale or managed database
transport, per-worker identity credentials, server-side authorization, and a
shared atomic compare-and-swap lease store that preserves monotonically
increasing per-task fencing generations. Every downstream side-effect store
must independently reject stale generations atomically. Multi-host concurrency
and crash-recovery tests, plus a dashboard proxy that never sends service
secrets to browser JavaScript, remain release gates. Only after those gates
should remote workers be attached.
