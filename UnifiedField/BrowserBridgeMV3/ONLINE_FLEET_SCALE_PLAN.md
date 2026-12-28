# Online fleet scale plan (10,000 remote workers)

## Scope boundary
10,000 means remote online worker registrations and leases. It does not mean 10,000 local processes, 10,000 Chrome extension service workers, or 10,000 simultaneous tasks on a single coordinator. Local pool limits remain 8 registered / 4 active.

## Topology
- 64 stable virtual shards, selected by SHA-256(workerId) modulo 64.
- Each shard owns worker leases, capability metadata, heartbeat timestamps and task claims.
- Worker identity must be stable across reconnects. Registration is idempotent by workerId.
- Each worker has one active task in this reference implementation. Pooling is per-shard and capability-aware.
- Queue is bounded to 2,000 pending tasks; overflow is rejected with ONLINE_BACKPRESSURE_FULL.
- Heartbeat lease is 30 seconds by default. Expiry marks the worker failed and releases its active slot. Re-registration/heartbeat restores liveness.
- The current code is a single-process in-memory reference coordinator. The 64 shards are logical partitions, not yet independent distributed nodes. Production multi-node deployment requires a durable lease/task store, shard ownership leases, fencing tokens, idempotent claims, and rebalancing.

## Resource containment
- Docker runtime cap: 2 CPU, 1 GiB container memory, Node heap capped at 768 MiB, read-only root, 16 MiB noexec tmpfs.
- Keep the coordinator behind an authenticated TLS reverse proxy. The example binds its published port to loopback; do not expose it directly to the public Internet.
- Measured ladder: 16 -> 144 -> 288 -> 576 -> 1,000 -> 10,000 logical registrations. Advance only after registration, heartbeat, task, acknowledgement, artifact, and test evidence at the previous rung.
- Degrade by refusing new registrations at cap, rejecting queue overflow, marking expired leases failed, and keeping local capacity unchanged.

## Required soak and acceptance gates
1. Registration ladder: 16 -> 144 -> 288 -> 576 -> 1,000 -> 10,000.
   Record per rung the exact accepted registrations, renewed heartbeats, dispatched tasks, worker acknowledgements, artifact files/receipt hashes, elapsed time, memory, admission limits, and test results. Label in-memory reference-coordinator measurements separately from remote service workers.
2. Heartbeat all registered workers at 10s cadence for 24 hours; measure p50/p95/p99 latency, missed lease percentage, CPU, RSS, heap, and event-loop delay.
3. Failure injection: kill 1%, 5%, then 10% of workers; verify expiry, active-slot release, reconnect, and no duplicate active task claims.
4. Network partition: isolate one shard for 45s; verify lease expiry, queue boundedness, recovery and idempotent re-registration.
5. Skew: route 80% of tasks to one capability; verify no shard or queue grows without bound.
6. Local guard: attempt 9 registrations and 5 simultaneous starts; expected outcomes are rejection of registration 9 and start 5.
7. Restart: restart coordinator and verify that the current in-memory implementation loses state. This is an expected known limitation and a production blocker until durable storage is added.
8. Security: wrong bearer token -> 401; missing token -> 401; oversized request -> connection rejected; no public listener without TLS proxy.

## Acceptance
- No local registration above 8 or active local workers above 4.
- Online registry admits at most 10,000.
- Queue never exceeds 2,000.
- No unbounded memory growth during 24-hour soak.
- Worker reconnect does not create duplicate registry records.
- No worker is routed after lease expiry.
- Every run records commit SHA, runtime version, test counts, load profile, raw metrics and failure injection results.

The checked-in `scale-soak.cjs` currently measures only in-memory registrations and heartbeats; it does not claim remote worker liveness, task acknowledgements, or worker artifacts. A rung without those observations is incomplete, not a passed acceptance rung. The registry uses the established 16 role definitions, but role labels and harness-generated receipts are not evidence of independent minds or live Copilot sessions.
