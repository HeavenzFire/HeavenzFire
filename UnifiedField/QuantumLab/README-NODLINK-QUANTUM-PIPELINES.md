# HeavenzFire Braided Nodlink + Quantum Pipelines

This implementation connects the existing 16-role dependency-DAG orchestrator to
three software subsystems:

1. A persistent nodlink graph with independently controlled valves at both ends.
2. A deterministic three-strand braid and Rodin-inspired discrete vortex planner.
3. The local Python Quantum Bridge simulator and shared cross-process task registry.

All services remain local. The orchestrator continues to bind to loopback. No
network replication, hardware quantum execution, or physical energy effects are
claimed by these modules.

## Architecture

```text
LocalOrchestrator (16 role DAG)
        |
        +-- topology preflight: every role dependency must have an open strand
        |
        +-- shared task registry: idempotent submit -> exclusive claim -> lease
        |       -> heartbeat -> completed/failed
        |
        +-- role dependency edges
                |
                +-- inner nodlink
                +-- middle nodlink
                +-- outer nodlink
                        |
                        +-- endpoint A: ingress / egress valves
                        +-- endpoint B: ingress / egress valves

Quantum API -> Python Quantum Bridge -> deterministic statevector simulator
Rodin plan  -> modulo-9 doubling -> four-lane fanout -> 12x5 discrete winding
```

### Nodlings and nodlinks

Each role is a node. Each dependency is represented by three parallel links:
`inner`, `middle`, and `outer`. Every link has four independent valve states:

- End A ingress
- End A egress
- End B ingress
- End B egress

Flow A -> B requires A egress and B ingress to be open.
Flow B -> A requires B egress and A ingress to be open.

Closing one strand reroutes the role dependency over another open strand. Closing
all three blocks the dependent role before any model inference begins. The
orchestrator returns HTTP 409 with the blocked dependency list. Valve state is
persisted to `data/nodlink-network.json`.

The file lock is exclusive and bounded. A lock timeout fails closed and reports
the lock path; the system never deletes a possibly live owner's lock.

### Braided role DAG

The existing 16-role DAG remains the authority for prerequisite ordering. The
braided graph supplies an independently testable route for each dependency.
The orchestrator records the selected link and lane in the task execution
record, then acquires a shared registry lease before running the DAG.

### Shared registry

The Python registry is shared by all cooperating local processes that use the
same absolute root directory. The orchestrator:

1. Submits with the local task UUID as an idempotency key.
2. Claims only the matching idempotency key (never steals another coordinator's task).
3. Renews the lease while the role DAG runs.
4. Marks the registry task completed or failed before returning the HTTP response.

The registry is not automatic ChatGPT conversation synchronization. Every local
agent must explicitly submit and claim tasks through this registry. Delivery is
at-least-once after lease expiry; external task handlers must be idempotent.

Default registry root: `coordination/state`.

## Rodin-inspired discrete circuit

The implementation uses the modulo-9 doubling loop:

`1 -> 2 -> 4 -> 8 -> 7 -> 5 -> 1`

The quadrupling circuit is two successive doublings, so seed 1 maps to 2 and
then 4 in digital-root modulo-9 arithmetic. A separate four-lane fanout emits
the coefficient branches `1, 2, 4, 8` for seed 1.

The discrete toroidal winding uses 12 cross-section positions and a step of 5
around the toroidal index. Since gcd(12,5)=1, all 12 positions are visited before
the path closes:

`0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7, 0`

This is a software index mapping, not a coil CAD model or electromagnetic
simulation. The term "quadrupling" describes arithmetic composition and
four-lane fanout only; it does not mean fourfold energy, power, or quantum gain.

Reference: Marko Rodin and Greg Volk, *The Rodin Number Map and Rodin Coil*,
Proceedings of the NPA (2010):
https://www.rexresearch.com/rodin/3-numbermapcoil.pdf

The paper describes the modulo-9 doubling sequence and the 12:5 toroidal
wrapping. In the paper, [11] is used as a map-cell coordinate for the upper-left cell, not
as a numbered diagram. The relevant toroidal illustration is Fig. 2. This
implementation uses the documented modulo-9 doubling sequence and 12:5 winding
as a discrete routing model; it does not reproduce the physical coil geometry.
If "Diagram 11" refers to another drawing, provide that source so its exact
node and crossing layout can be modeled separately.

## Orchestrator API

All `/api/*` endpoints use the orchestrator's configured bearer-token policy.
The orchestrator remains loopback-only.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/topology` | Network state, role braid plan, vortex plan |
| GET | `/api/topology/rodin` | Doubling, quadrupling, 12:5 winding |
| POST | `/api/topology/links/{id}/valves` | Open/close one endpoint valve |
| POST | `/api/topology/route` | Find a currently open directed route |
| GET | `/api/quantum/health` | Simulator/hardware availability |
| POST | `/api/quantum/experiments/bell` | Execute a Bell-state simulation |
| POST | `/api/quantum/experiments/ghz` | Execute a GHZ-state simulation |

Valve request body:

```json
{
  "end": "a",
  "valve": "egress",
  "open": false
}
```

Route request body:

```json
{
  "from": "architect",
  "to": "planner",
  "maxHops": 16
}
```

Quantum experiment request body:

```json
{
  "shots": 1024,
  "seed": 369
}
```

GHZ requests may also specify `qubits` (2..12). The HTTP bridge caps shots at
4096 to bound local execution. The standalone Python API supports up to 1,000,000
shots. All responses explicitly identify `execution_mode: simulation`.
Hardware remains unavailable until a real provider adapter is configured.

## Run and verify

From the repository root:

```powershell
# Start the orchestrator with existing trusted-approval and bearer-token configuration
$env:HF_PYTHON_EXECUTABLE = "python"
node .\UnifiedField\LocalOrchestrator\orchestrator.cjs

# Focused Node tests
node --test .\UnifiedField\LocalOrchestrator\orchestrator.test.cjs
node --test .\UnifiedField\QuantumLab\sixteen-role-orchestrator.test.cjs
node --test .\UnifiedField\QuantumLab\nodlink-network.test.cjs
node --test .\UnifiedField\QuantumLab\quantum-orchestrator-bridge.test.cjs

# Python tests
python -m unittest discover -s .\UnifiedField\QuantumLab\coordination -v
python -m unittest discover -s .\UnifiedField\QuantumLab\quantum\tests -v
```

## Limitations

- The role braid is a dispatch-control graph, not a network overlay or data plane.
- Valve state controls software task routing only.
- The vortex plan is deterministic discrete topology; no fluid or electromagnetic
  field is solved.
- The Quantum Bridge is a classical statevector simulator, not a QPU.
- No quantum advantage, free energy, or fourfold physical amplification is claimed.
