# Tensor-Gyroidial Mesh Planner — Increment 01

## Purpose

Add a deterministic, local-first topology proposal layer for UnifiedField. It combines a periodic gyroid implicit field with normalized node coordinates and tensor metadata (capabilities, capacity, and current load).

## Implementation

- `tensor-gyroidial-topology.cjs`: pure planner and capability-aware candidate ranking.
- `tensor-gyroidial-topology.test.cjs`: deterministic, bounds, input validation, topology integrity, and routing-candidate tests.

The gyroid field is:

`sin(2πx)cos(2πy) + sin(2πy)cos(2πz) + sin(2πz)cos(2πx)`

Nodes are placed in a periodic normalized unit cell. Pair affinity combines wrapped spatial proximity and proximity to the implicit gyroid zero-level surface. Each node receives at most the configured number of outgoing neighbors. Candidate ranking filters for required capabilities and available capacity, then ranks by capacity headroom and graph connectivity.

## Safety and operating boundary

This increment is **PLAN_ONLY**. It does not open sockets, contact peers, register workers, dispatch tasks, replicate data, change service configuration, or launch agents. The caller supplies coordinates and resource metadata; these values are not live device telemetry. All planned edges are proposals, not verified network connections.

## Validation target

Run:

```powershell
node --check .\tensor-gyroidial-topology.cjs
node --test .\tensor-gyroidial-topology.test.cjs
node --test .\uf-topology.test.cjs .\worker-registry.test.cjs .\service-manifest.test.cjs .\heavenzfire-mesh-bridge.test.cjs
```

The planner's affinity heuristic must be benchmarked against the existing deterministic cluster/ring topology before claiming lower latency, higher resilience, or better throughput. This module is an experimental topology proposal, not a demonstrated physical or quantum advantage.

## Next integration stage

1. Map actual local worker identities to explicit capability and capacity manifests.
2. Gather live resource telemetry through existing health/task APIs without treating HTTP reachability as readiness.
3. Compare the gyroid-informed planner against ring, bounded-neighbor, and full-mesh baselines using identical node/task traces.
4. Only after benchmark and security review, propose a separate approval-gated adapter into the task dispatcher.
5. Keep PeerLink deployment separate until a second device is online and end-to-end tests are possible.

## CLI usage

From the QuantumLab directory:

```powershell
node .\tensor-gyroidial-topology-cli.cjs --input .\tensor-gyroidial-nodes.example.json
node --test .\tensor-gyroidial-topology.test.cjs
```

The CLI emits a JSON object containing the topology plan and, when a task is present in the input manifest, ranked eligible candidates. The sample includes a staged future peer only as hypothetical input; it does not indicate that PeerLink is connected.
