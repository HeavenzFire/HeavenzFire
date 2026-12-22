# Uptime100 worker fleet

This is an execution harness for **real Node.js worker threads**. It does not claim to launch 104 independent AI agents, machines, containers, or durable services.

## Topology

| Archetype | Concurrent replicas |
|---|---:|
| coordinator | 13 |
| planner | 13 |
| verifier | 13 |
| provenance-auditor | 13 |
| safety-gate | 13 |
| resilience-tester | 13 |
| recovery-worker | 13 |
| observer | 13 |
| **Total** | **104** |

Each archetype uses a 7-of-13 majority threshold and can lose at most six replicas while retaining that threshold. The harness assigns a coordinator-side leader as the lexicographically lowest active UUID. This is deterministic selection, **not distributed leader election or consensus**.

## Execution and evidence

Run with Node.js 20 or newer:

```sh
GITHUB_SHA=$(git rev-parse HEAD) node ops/uptime100/fleet.mjs > uptime100-report.json
node --test ops/uptime100/fleet.test.mjs
```

The runner requires a full 40-character source commit SHA. It starts 104 concurrent workers, waits for a provenance-valid heartbeat from every worker, performs a controlled termination of one coordinator replica, starts a replacement with a new UUID, and measures time to its first valid heartbeat. The JSON report includes every instance ID, heartbeat count, archetype, generation, alignment result, source SHA, and provenance digest.

The CI workflow executes the harness on a GitHub-hosted runner and preserves the report as a 14-day workflow artifact. This is an **ephemeral execution window**, not a deployment or a 24/7 service.

## Alignment contract

Every heartbeat must carry:
- Charter: `heavenzfire.uptime100.charter.v1`
- Goal: `maintain aligned, independently observable worker capacity`
- Terminology: `emulation-not-simulation`
- A full source commit SHA and a SHA-256 provenance digest
- A unique instance UUID and one of the eight registered archetypes

A missing or mismatched field fails closed. The checker reports explicit reasons; no unverified worker is counted as aligned.

## Redundancy, failover, and availability

- Replication factor: 13 per archetype.
- Quorum: 7 per archetype.
- Tested failure: one coordinator worker is deliberately terminated and replaced.
- Restart path: parent supervisor observes worker termination, starts a new worker with a new UUID, and waits for a valid heartbeat.
- The report records measured worker-replacement recovery time in milliseconds.
- Quorum availability is measured from 100 ms samples over the short execution window. The formula is:

  `measured quorum availability = quorum-up samples / total samples × 100%`

- Theoretical independent-replica availability is calculated as:

  `sum(C(13,k) × p^k × (1-p)^(13-k), k=7..13)`

  with `p=0.99`. This assumes independent replicas. That assumption does **not** hold for this worker-thread harness because all replicas share one process and one host; the theoretical figure is illustrative only.

## Explicit negatives / SPOFs

1. **Coordinator process:** one parent process owns the registry, supervision, and leader selection. A parent crash stops all 104 workers. Not mitigated.
2. **Host/runner:** all workers share one machine. Host loss stops the whole fleet. Not mitigated.
3. **No durable checkpointing:** checkpoint interval is unset; state is in-memory and disposable.
4. **No distributed consensus:** the 7-of-13 quorum is measured by one coordinator, not agreed by independent nodes.
5. **No persistent deployment:** the CI runner shuts down after the job. The run cannot establish long-term uptime or a 100% service SLO.

The report's measured uptime applies only to sampled archetype quorum availability during that CI run. A 100% result over a short window is not a 100% long-term uptime claim. Service-level MTTR is not established if no quorum outage occurs; the recorded recovery measurement is for one worker replacement.

## Scope

The workers execute a bounded alignment/heartbeat loop. They do not invoke LLMs, make external requests, access secrets, perform autonomous actions, or represent independent human-like personas. This keeps the test low-dependency and low-activity while verifying the mechanics that can be measured on a single runner.
