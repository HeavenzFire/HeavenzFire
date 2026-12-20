# W5-9 Sovereign Compute Fabric

A local-first scheduling/control-plane prototype for authorized HeavenzFire nodes.

## Scope and safety boundary

- No cloud coordinator, telemetry, account dependency, process spawning, shell access, or implicit execution.
- Worker registration is explicit. A worker is a declared resource/capability record, not a remote code-execution endpoint.
- The caller owns transport, process isolation, authentication, persistence, and the actual execution lifecycle.
- Task IDs are idempotency keys. Reusing an ID with a different SHA-256 payload digest fails closed.
- Scheduling is deterministic: descending priority, then task ID; eligible workers are selected by normalized CPU load, memory load, then worker ID.
- CPU is represented in millicores, memory in MiB, GPU in slots, and energy in estimated/actual mWh.
- Energy is reserved before a lease is issued and reconciled on completion. An actual-energy overrun beyond the configured budget is rejected and leaves the lease visible for operator intervention.
- Fractal child creation is explicit, lineage-checked, and bounded by maximum depth, fanout, and queue size. No automatic recursive spawning occurs.

## API

`LocalComputeScheduler.register_worker(Worker(...))`
`LocalComputeScheduler.submit(Task(...))`
`LocalComputeScheduler.claim()` returns a lease assignment or `None`.
`LocalComputeScheduler.complete(task_id, actual_energy_mwh=..., success=True)`
`LocalComputeScheduler.spawn_children(parent_id, children)`
`LocalComputeScheduler.snapshot()`

The module uses only the Python standard library and is designed for deterministic tests. It is an in-memory prototype, not a durable distributed scheduler or a claim of live cluster operation.

## Verification

```bash
python -m unittest discover -s tests -p 'test_compute_cluster.py' -v
python -m compileall -q compute
```

## Production integration gates

Before connecting PeerLink or any worker runtime: authenticated node identity, signed task envelopes, replay protection, per-worker sandboxing, bounded output, lease expiry/recovery, durable event journal, cancellation, measured energy telemetry, and independent security review. Keep network transport separate from this scheduler.
