# G6 process-level worker pilot

This pilot uses the existing append-only, fsync-backed worker lease registry
and starts actual independent Node.js worker processes. Each process registers
a stable identity, heartbeats, claims an exclusive lease, invokes a locally
registered handler, writes a SHA-256-addressed evidence artifact, and completes
the lease. It does not create 100 model instances or claim that synthetic
compute throughput predicts LLM throughput.

## Run the 10-worker smoke pilot

\`node UnifiedField/AgentFleet/fleet-pilot.cjs 10 40 2048\`

## Run the 100-worker capacity pilot

\`node UnifiedField/AgentFleet/fleet-pilot.cjs 100 200 2048\`

Arguments are worker processes, tasks, and SHA-256 iterations per task. The CI run uses 2,048 iterations per task to keep handlers active long enough to measure overlapping work; the 100-worker job processes 200 tasks.
The worker count is hard-capped at 100 in this pilot. The script reports
elapsed time, completed tasks/second, measured peak concurrent handler
executions, p50/p95 queue wait, p50/p95 worker service duration, registry counts,
event count, evidence file count, and event-chain integrity.

## What this proves

- Separate OS processes share one durable queue and compete for exclusive
  leases; duplicate claims are prevented by the registry's filesystem lock.
- The local handler is an allowlisted deterministic SHA-256 workload.
- Every successful task has a local evidence artifact and matching output
  digest, and the registry event chain verifies after the run.
- The reported peak concurrency comes from start/finish events appended by
  the worker processes, not from configured worker count.

## What it does not prove

- No LLM inference is performed by this synthetic handler.
- This is single-host filesystem coordination, not a multi-host distributed
  database or consensus protocol.
- A 100-process pilot does not establish a 1,000-process deployment.
- Do not expose the loopback orchestrator or event journal to the public
  internet. Production model workers remain bounded by the existing
  loopback-only Ollama worker adapter and task-bound approval path.

## Scale gates

1. 10 processes: validate handler execution, lease exclusivity, artifact
   completeness, and queue drain.
2. 100 processes: measure contention, throughput, p95 queue wait, memory,
   CPU, and recovery under worker termination. Repeat at least three times.
3. 1,000 logical slots: shard across bounded worker pools only after a
   transactional shared coordinator, fencing generations, per-worker
   identity, quotas, and cross-host recovery tests exist.

A pilot is accepted only when completed tasks equal enqueued tasks, failed
tasks are zero, artifact count equals completed task count, and the event
chain verifies. Performance values are measurements from the machine that
ran the command; do not copy them into release claims without the JSON result.

## First CI baseline (historical measurement)

The first PR-triggered GitHub Actions run executed on merge ref
`3cf6546b4c7f32abe96f59855547284841f86e33` using Node.js 20.20.2 on
`ubuntu-latest`. It passed all 13 tests and both process pilots. This
baseline predates the follow-up idle-heartbeat and artifact-integrity
hardening commits; the latest branch head needs a fresh CI run before its
changes are considered verified.

| Pilot | Tasks | Elapsed | Throughput | Peak concurrent handlers | Queue wait p50 / p95 | Worker service p50 / p95 |
|---|---:|---:|---:|---:|---:|---:|
| 10 processes | 40 | 645.413 ms | 61.976 tasks/s | 6 | 331 / 494 ms | 3 / 118 ms |
| 100 processes | 400 | 40,072.867 ms | 9.982 tasks/s | 40 | 12,250 / 21,827 ms | 984 / 4,597 ms |

Both runs ended with all tasks completed, zero failed/queued/leased tasks,
the expected number of evidence files, and a valid registry hash chain.
The 100-process result is not linear scaling: throughput was lower than the
10-process run and only 40 handlers overlapped at peak. This is evidence of
a single-host coordination/contention bottleneck, not evidence of 100-way
effective compute scaling. The service-duration measurement includes
artifact persistence and registry completion, not just SHA-256 CPU time.

The branch subsequently added artifact-to-ledger digest checks, exact
measurement-event checks, and reduced idle heartbeat writes. Those changes
are not covered by the historical run above; require a fresh workflow run
before treating them as verified.


## Contention diagnosis and G6 mitigation

Inspection of the shared \`worker-lease-registry.cjs\` explains the observed
single-host contention: every registry operation acquires one filesystem
lock, reads the complete JSONL event log, replays/projects the complete
history, appends an event, and fsyncs while holding that lock. Claiming is
therefore serialized and becomes increasingly expensive as the journal grows.
The original pilot worker loop also called \`snapshot()\` before every claim,
causing every idle poll to replay the entire journal again.

G6 has now removed the unconditional per-iteration snapshot. A worker checks
global completion only after an empty claim and at most once per 500 ms; idle
polling uses exponential backoff from 5 ms to 250 ms and resets after a claim.
This reduces avoidable idle snapshot traffic. It does **not** remove the
registry's global claim lock, event-log replay, or fsync serialization.

The next architectural optimization should be a bounded batch-claim API or
sharded durable queues with per-shard journals and locks, plus a coordinator
that can prove global completion. Do not claim that the backoff change fixes
the core serialization bottleneck until a fresh 10/100 process run measures
it. The previous baseline remains the only verified performance dataset.

The current PR workflow uses 10 processes / 40 tasks / 2,048 iterations and
100 processes / 200 tasks / 2,048 iterations. Those changed workloads require
new CI measurements; do not compare them directly with the historical
40/400-task, 64-iteration run without normalizing workload.
