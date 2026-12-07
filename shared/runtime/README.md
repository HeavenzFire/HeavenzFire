# Shared runtime primitives

## Bounded worker pool

`bounded-runner.cjs` executes independent work with a hard worker ceiling, stable input-order results, per-item failure isolation, and optional active-worker telemetry. It is not a dependency-DAG scheduler or distributed task broker.

## Capacity governor

`capacity-governor.cjs` centralizes admission calculations for the API swarm, LocalOrchestrator, and Termux inference fabric.

The versioned plan reports:
- requested, configured, CPU, memory, and backend limits;
- effective and currently available worker slots;
- available/total memory, configured reserve, and estimated memory per worker;
- logical CPU count and platform-available load-average telemetry;
- limiting factors and an explicit admission reason.

The governor reserves process-local worker slots synchronously and returns an idempotent `release()` function. Callers must release reservations in `finally` blocks. The resource provider is intentionally synchronous so concurrent admission decisions cannot race across an `await`.

### Policy defaults and configuration

| Setting | Default | Environment override |
|---|---:|---|
| Maximum workers | 32 | `HF_CAPACITY_MAX_WORKERS` |
| Reserved memory | 512 MiB | `HF_CAPACITY_RESERVE_MEMORY_MB` |
| Estimated memory per worker | 128 MiB | `HF_CAPACITY_MEMORY_PER_WORKER_MB` |

A component's own configured maximum can be lower than the shared maximum. Memory estimates are admission heuristics, not measurements of actual per-request memory. Operators should calibrate them with representative workloads and keep a safety reserve.

CPU load average is advisory only and is unavailable on Windows through Node's `os.loadavg()`. CPU-bound workloads are capped by logical CPU count; I/O-bound workloads use configured, memory, and backend ceilings while reporting CPU telemetry. No claim of instantaneous CPU utilization is made.

**Scope boundary:** reservations coordinate only callers sharing the same `CapacityGovernor` instance in one Node.js process. Separate processes or devices do not share reservations. Cross-process or distributed capacity coordination requires a separately authenticated coordinator/lease protocol and is not implemented here. Backend-specific leases remain owned by the Termux fabric, and dependency-DAG scheduling remains owned by the QuantumLab orchestrator.

If memory telemetry is missing, the governor grants zero workers rather than assuming capacity. If the reserve cannot be maintained, admission is rejected or queued work is failed by the caller's existing lifecycle policy; approved tasks are not silently marked as running.

## Scaling benchmark

Run from repository root:

```sh
node shared/runtime/benchmarks/capacity-scaling.cjs
```

Optional controls:

```sh
node shared/runtime/benchmarks/capacity-scaling.cjs --tasks=64 --rounds=5 --delay-ms=8 --workers=1,2,4,8,16,32
```

The harness measures the shared bounded runner using synthetic asynchronous delay plus per-task SHA-256 work. It reports median and p95 wall time, median tasks/second, peak active workers, and heap delta, alongside a host resource snapshot. The capacity fixture is synthetic and deliberately generous so each requested concurrency level can be compared.

This is a scheduler microbenchmark, **not** a model-inference benchmark, provider throughput test, multi-process contention test, or production capacity certification. Compare runs on the same machine/runtime with stable background load. Provider-specific throughput claims require a separate controlled benchmark against the actual model/backend.
