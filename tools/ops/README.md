# HeavenzFire operational CLI

Read-only status surface for the Canopy/Guardian supervisor, durable Dot state, hosted proof runs, readiness gates, queue counters, and sampled inference evidence.

```sh
node tools/ops/heavenzfire-ops.cjs status --json
node tools/ops/heavenzfire-ops.cjs health --json
node tools/ops/heavenzfire-ops.cjs queue --json --state-dir /path/to/service-state
node tools/ops/heavenzfire-ops.cjs readiness --json --readiness /path/to/readiness-manifest.json --run-status-file /path/to/run-status.json
node --test tools/ops/heavenzfire-ops.test.cjs
```

Exit codes: 0 PASS, 1 operational error, 2 HOLD, 3 INVALID. Health probes are loopback-only. Durable-state inspection is read-only and does not acquire or remove the writer lock. Missing hosted-run evidence defaults to queued/HOLD; inference is not assumed from assignments. The CLI never starts services, launches workloads, pulls models, or spends resources.
