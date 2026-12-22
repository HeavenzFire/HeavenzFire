# Unified Field Agentic Swarm — Dots integration increment

## Purpose

This increment connects Dots' approval-gated work queue to a bounded service-health watchdog. It is an integration layer, not a claim that every HeavenzFire subsystem has been consolidated, deployed, or independently verified.

## Existing components retained as authorities

| Component | Responsibility retained | Integration boundary |
|---|---|---|
| Dots Core | Durable journal, signed owner approval, leases, pause/resume | Supervisor queue and approval gate |
| LocalOrchestrator | 16-role dependency DAG, bounded role concurrency, task/evidence lifecycle | Specialist execution adapter; not reimplemented here |
| Worker Lease Registry | Shared local worker/task leases | Existing authoritative lease view; no competing registry |
| PeerLink | Authenticated remote inference transport | Explicitly configured inference adapter only |
| HeavenzFire MCP | Narrow workstation interface | Separate privileged boundary; never exposed to model workers |
| Muse / independent verifier | Independent evidence review | Outside self-attestation and supervisor trust boundary |
| AgentHive / Commander | Existing role fleet and controlled worker catalogue | Candidate adapters after contract and branch compatibility review |

## New watchdog contract

`dots-service-watchdog.cjs` accepts an explicit list of service descriptors and injected, read-only probe functions. Each probe receives `{ signal }` and must honor its `AbortSignal` for cooperative cancellation. It:

- validates unique service IDs, dependencies, and acyclic dependency order;
- records health, latency, queue depth, capacity utilization, and error-rate signals when supplied;
- distinguishes `healthy`, `degraded`, `down`, and `unknown`;
- propagates unavailable dependencies as `unknown`, rather than inventing a downstream outage;
- emits ternary admission guidance: `+1` healthy, `0` degraded/unknown, `-1` explicitly down;
- flags saturation, latency, elevated errors, and critical dependency risks;
- optionally creates Dots `maintenance` tasks as approval-pending proposals, using deterministic idempotency keys.

It does not restart services, kill processes, change configuration, claim remote work, or take other side effects. `automaticRemediation` is always false. A future remediation worker must have narrow capabilities, signed task approval, independent precondition checks, cooperative cancellation, and a separately reviewed rollback policy.

## Bottleneck and systemic-risk model

- **Capacity bottleneck:** active workers / declared capacity crosses the configured warning ratio.
- **Queue pressure:** queue depth above the configured `queueWarningDepth` threshold degrades the service; the current default is 100, and adapters may override it for service-specific limits.
- **Latency:** probe latency above the configured threshold degrades the service.
- **Error pressure:** reported error rate above threshold degrades the service.
- **Dependency propagation:** a service whose prerequisite is down or unknown is marked unknown and identifies the blocking dependency.
- **Systemic risk:** `elevated` when a critical service is not healthy; `watch` for noncritical degradation/unknown; otherwise `nominal`.

This is an observation and admission signal, not a guarantee against collapse. Probe waiting is bounded and the watchdog aborts the supplied signal on timeout; probes that ignore cancellation may continue running, so adapters must cooperate. Probes must be read-only, privacy-minimizing, and locally configured. No telemetry is sent to a hosted collector.

## Test

```sh
node --check UnifiedField/Dots/dots-service-watchdog.cjs
node --test UnifiedField/Dots/dots-service-watchdog.test.cjs
```

## Remaining integration gates

1. Add explicit read-only probes for LocalOrchestrator, PeerLink, MCP, journal integrity, and worker lease freshness; verify each endpoint and authentication model.
2. Map existing worker roles and service owners to capability-scoped adapters; do not duplicate the 16-role DAG or lease registry.
3. Add bounded polling cadence, stale-sample handling, and alert deduplication before unattended operation.
4. Add independent verifier checks over source SHA, journal evidence, test results, and probe provenance.
5. Exercise failure injection and recovery drills on the owner's workstation; no real deployment or machine-level resilience is claimed by repository tests.
6. Do not enable automatic restarts or other corrective side effects until per-action signed approvals, cancellation, isolation, and rollback are tested.

## Status

This increment provides the watchdog engine and unit tests. It does not yet wire real service probes, start background polling, connect every repository, deploy workers, or prove real-world systemic-collapse prevention. Synthetic probe tests are test fixtures only.


## Continuous build and integration pipeline

The branch adds `.github/workflows/unified-field-continuous-build.yml`. It runs on relevant pushes to `feat/unified-field-agentic-swarm-*`, pull requests touching the covered subsystems, and manual dispatch.

Validation lanes:

1. **Syntax and contracts:** Node 20 and 22 syntax checks for Dots, LocalOrchestrator, PeerLink, QuantumLab, and FieldCore; validates the canonical 16-role DAG, dependency references, and concurrency ceiling.
2. **Dots tests:** signed approvals, journal replay, API behavior, PeerLink worker adapter, and service watchdog.
3. **Orchestration tests:** LocalOrchestrator lifecycle, shared worker leases, sixteen-role DAG, quantum bridge, and trusted-approval boundary.
4. **PeerLink tests:** transport, worker leases, journal/snapshot recovery, and protocol behavior.
5. **Build gate:** fails unless every validation lane succeeds.

The pipeline uses read-only repository permissions, no package installation, no hosted telemetry collector, no secrets, no deployment, and no automatic remediation. It is a CI validation pipeline, not a release/deployment pipeline. A green run establishes only that the included checks passed on the runner; Windows workstation behavior, live model quality, external verifier independence, and real-world resilience remain separate evidence gates.

Run locally from the repository root:

```sh
node --check UnifiedField/Dots/dots-service-watchdog.cjs
node --test UnifiedField/Dots/dots-core.test.cjs UnifiedField/Dots/dots-server.test.cjs UnifiedField/Dots/dots-peerlink-worker.test.cjs UnifiedField/Dots/dots-service-watchdog.test.cjs
node --test UnifiedField/LocalOrchestrator/orchestrator.test.cjs UnifiedField/LocalOrchestrator/worker-lease-registry.test.cjs UnifiedField/QuantumLab/sixteen-role-orchestrator.test.cjs UnifiedField/QuantumLab/quantum-orchestrator-bridge.test.cjs UnifiedField/FieldCore/trusted-approval.test.cjs
node --test UnifiedField/PeerLink/peerlink.test.cjs
```
