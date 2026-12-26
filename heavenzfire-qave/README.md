# HeavenzFire QAVE — Gyroid MIS pilot

**Attribution:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Experiment:** HF-QAVE-GMIS-001 / pilot HF-QAVE-GMIS-001-P0  
**Status:** Pilot code and protocol; no quantum advantage demonstrated.

## Existing work reused

This pilot extends the existing research rather than creating a duplicate geometry/QAOA stack:

- `UnifiedField/QuantumLab/quantum/geometry/gyroid_graph.py` supplies the existing classical Gyroid implicit field and periodic-distance utilities. The pilot imports the mathematical field definition but intentionally uses the protocol's ordinary Euclidean graph distance.
- `UnifiedField/QuantumLab/quantum/research/w7_3_hybrid/hybrid.py` supplies the existing NumPy statevector `_apply_rx` mixer kernel.
- `UnifiedField/QuantumLab/quantum/geometry/topology.py` is the existing bounded gyroid proximity graph builder; it is not reused as the pilot graph builder because its periodic metric, affinity weighting, and neighbor cap differ from the frozen experiment specification.
- `UnifiedField/QuantumLab/recreation_2026_12_19/benchmark_scaling.py` and its preregistration are existing QUBO/statevector benchmark work. They are not silently treated as this Gyroid MIS experiment.

## What the pilot does

1. Builds the exact `z=0` Gyroid slice `g(x,y,0)=sin(x)cos(y)+sin(y)`, derived directly from the repository gyroid field `sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x)` at `z=0`.
2. Samples the fixed 64×64 grid over `[0,2π)²`, retaining points where `|g|≤0.35`.
3. Selects `n` points without replacement from the eligible set using the frozen NumPy seed formula.
4. Adds an edge for ordinary Euclidean separation `≤0.65`; graph distances are deliberately not wrapped periodically.
5. Freezes each adjacency matrix using canonical JSON and SHA-256.
6. Runs the HeavenzFire NumPy greedy/restart/local-improvement baseline.
7. Runs exact MIS through SciPy 1.16.3's MILP interface backed by HiGHS, with a 30-second wall-clock cap, requiring an optimal status and zero reported MIP gap.
8. Independently cross-checks every exact optimum with exhaustive enumeration for the pilot sizes.
9. Runs p=1 QAOA with the registered MIS penalty, three COBYLA starts, a maximum of 30 evaluations per start, 2,048 samples per objective evaluation, and 2,048 validation shots. The QAOA statevector is classical NumPy emulation only.

## Capability and limitation ledger

| Capability | Current status |
|---|---|
| Gyroid slice and deterministic instance generation | Implemented; fixed grid/threshold/seeds |
| Graph hash and reproducibility | Implemented |
| NumPy MIS heuristic | Implemented; seeded restarts and 1-for-2 improvement |
| Optimized exact MIS | SciPy 1.16.3 / bundled HiGHS; requires optimal status |
| Independent optimum verification | Exhaustive enumeration for n≤24 |
| QAOA p=1 simulator | NumPy statevector, bounded to 20 qubits |
| COBYLA optimizer | SciPy pinned; three fixed starts |
| Real QPU | Not configured; zero hardware runs |
| Quantum speedup / advantage | Not demonstrated |
| End-to-end QPU timing and cost | Not available |

## Run locally (offline after dependencies are installed)

From the repository root:

```bash
python -m pip install numpy==2.3.5 scipy==1.16.3
python -m unittest discover -s heavenzfire-qave/tests -v
python heavenzfire-qave/src/run_pilot.py --output-dir heavenzfire-qave/results
```

The runtime uses no network clients, cloud inference, telemetry, or external data. The registered Gyroid slice is checked against the repository’s canonical 3D field. CI installs the pinned scientific Python wheels before the tests; the test suite blocks socket connection attempts while exercising the generation and QAOA paths. That is a code-path egress assertion, not an OS firewall certification.

## Timing and interpretation

The runner records geometry generation separately from NumPy, HiGHS, exhaustive-oracle, and QAOA simulator times. It also records geometry-inclusive times. The primary classical comparator is the fastest validated classical method at the same registered quality target; the exact reference establishes alpha(G), and each candidate solution is independently feasibility-checked. Full selected-vertex outputs are retained in `classical_solutions.json`. These are local classical pilot measurements. The simulator runtime is not QPU runtime and is not used as evidence of quantum advantage. The pilot reports whether each method reaches `ceil(0.95*alpha(G))`; it does not claim a speedup.

The runner preserves every QAOA optimizer-evaluation shot sequence and validation shot sequence in `qaoa_measurements.json.gz`, together with seeds, graph hashes, environment metadata, and artifact SHA-256 hashes. Raw measurements are retained even when unfavorable.

The pilot graph generator may produce sparse or trivial instances. That is a result to report, not a reason to silently change the threshold, radius, seed, or graph metric. If the instances are degenerate or trivially solved, the protocol's no-go gate applies.

## Confirmatory experiment remains separate

The amended draft protocol proposes confirmation sizes n={24,32,40}, 30 independent held-out graphs per size, three QPU executions and three classical repetitions per graph (270 planned QPU executions), 10,000 paired bootstrap replicates, Holm correction, and an adjusted one-sided 95% lower confidence-bound speedup threshold above 1.20 at every size. No confirmation is preregistered or authorized yet. It requires a real QPU, frozen backend/calibration/transpilation, a mature exact solver, a cost ceiling, and independent replication. None of those confirmation runs are performed by this pilot.

No QPU is configured in the existing repository's bridge health report; hardware execution fails closed. There is no paid access or spend authorized in this work.
