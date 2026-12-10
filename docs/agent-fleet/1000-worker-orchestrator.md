# Deterministic 1,000-worker orchestration plan

## Objective

Scale HeavenzFire from its current 16-role dependency DAG and existing
72-job GitHub Actions validation matrix toward a measured 1,000-slot
agent workforce. The target is a capacity goal, not a claim that 1,000
independent model processes are already running.

## Existing components

- `UnifiedField/FieldCore/agent-role-registry.cjs`: canonical 16-role DAG.
- `UnifiedField/FieldCore/shared-task-contract.cjs`: approval-aware task
  state transitions and evidence records.
- `UnifiedField/AgentHive/hive.cjs`: dependency-aware model dispatch,
  currently capped at 16 concurrent role calls.
- `.github/workflows/cloud-agent-hive.yml`: approval-gated PeerLink
  execution, currently bounded by online peers and a maximum of 16.
- `.github/workflows/github-72-worker-swarm.yml`: 72 parallel
  repository-validation shards; these are CI workers, not 72 autonomous
  model agents.
- Local Unified Field dashboard: service and task visibility, but it
  needs a unified cross-runner heartbeat and task-status feed.

## Target architecture

1. **Task control plane** — durable task IDs, immutable input snapshots,
   deterministic seeds, dependency DAG, idempotency keys, bounded retries,
   deadlines, cancellation, and explicit approval state.
2. **Logical worker registry** — up to 1,000 stable worker slots with
   role, workstream, capability labels, backend, lease, heartbeat,
   current task, last result, and status.
3. **Execution plane** — GitHub Actions shards and approved self-hosted
   runners. A shard may process multiple logical slots. Do not launch
   1,000 heavyweight processes by default.
4. **Evidence plane** — append-only run events and task artifacts;
   outputs are untrusted until independently tested or reviewed.
5. **Dashboard** — aggregate actual live leases and heartbeats, not
   registered slots or workflow matrix size. Show queued, running,
   idle, blocked, completed, failed, and stale workers separately.

## Determinism contract

For each task, persist a canonical input document, protocol version,
seed, task ID, dependency result hashes, selected model/backend,
generation settings, and tool-policy version. Derive the idempotency
key from the canonical task envelope. Replays must use the same
captured inputs and policy; model inference may still vary unless the
backend provides deterministic decoding and a pinned model artifact.
Never label probabilistic model output as deterministic merely because
the scheduler is deterministic.

## Scale-up gates

- **Gate 0 — inventory:** reconcile the role registry, local orchestrator,
  PeerLink runner, GitHub workflows, and dashboard.
- **Gate 1 — 16:** verify task lifecycle, leases, heartbeat expiry,
  cancellation, retry bounds, duplicate suppression, and evidence hashes.
- **Gate 2 — 72:** run the existing GitHub validation swarm and measure
  queue delay, runner start delay, completion, and artifact completeness.
- **Gate 3 — 250:** test sharded logical slots with bounded concurrency,
  rate limits, budget ceilings, and backpressure.
- **Gate 4 — 1,000:** enable only after quota approval, durable shared
  coordination, recovery tests, and measured provider capacity.

## Safety and cost boundaries

- GitHub Actions minutes, runner concurrency, model-provider rate limits,
  and API spend are hard ceilings, not assumptions.
- Remote model execution remains approval-gated and uses GitHub
  environment protection plus repository secrets.
- Never put credentials, private task payloads, or personal data in
  public artifacts or logs.
- No autonomous merges, releases, destructive changes, or security
  enforcement actions without scoped authorization and independent
  verification.
- A worker is **running** only while it holds a valid lease and reports
  a fresh heartbeat. An expired lease is **stale**, not active.

## Dashboard API event contract (v1 proposal)

Each event should include: `schema`, `eventId`, `runId`, `taskId`,
`workerId`, `workstream`, `role`, `backend`, `status`,
`attempt`, `leaseExpiresAt`, `heartbeatAt`, `inputSha256`,
`outputSha256`, and `observedAt`. The dashboard must reject malformed
events, deduplicate by `eventId`, and mark stale workers when their
lease expires. Store event history separately from the current-state
projection.

## Current honest baseline (2026-12-10)

The repository contains a 16-role dependency DAG, a cloud Hive runner
capped at 16 concurrent role calls, a candidate blueprint registry,
a local task journal, and a separate 72-shard GitHub Actions static
validation workflow.

The latest recorded 72-worker validation run completed with all 72
worker jobs and the aggregate job successful. This proves that the
static repository-validation shards completed for that commit; it does
not prove 72 autonomous model agents or 1,000 active workers.

The local Unified Field dashboard now has a GitHub Actions execution
panel that reads public workflow-run and job status data. It separates
cloud model-orchestration jobs from repository-validation jobs and
reports active, queued, and recent validation status. The panel is
observability only; it does not dispatch jobs or provide a durable
cross-runner lease service.

The next engineering milestone is a durable, authenticated shared
lease/heartbeat service that remote GitHub workers can reach without
exposing the local dashboard or its credentials. Until that exists,
GitHub Actions job state is the source of truth for GitHub execution,
and local registry state is the source of truth for local workers.
