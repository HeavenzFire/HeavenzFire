# Quantum output recreation — 2026-12-19

## Numbers first
- Tunneling arithmetic fixtures: 4 defined; dimensionless normalized-unit arithmetic, not measurements.
- Heavy-pixel model: 16 x 16 = 256 synthetic pixels by default.
- UHA-01: 64 samples by default over 1 second at 64 Hz; illustrative parameters, not recovered canonical constants. Acronym expansion unknown.
- Gyroid scan: 16^3 = 4,096 voxels per iso-level; illustrative levels -0.5, 0, +0.5.
- Tuesday Questions canon: 0 question entries recovered; provenance index records known/unknown sources.
- Empirical observations: 0. Physical realizability: unproven.

## Tunneling arithmetic
Uses rectangular-barrier WKB for E < V:
T = exp(-2 kappa a), kappa = sqrt(2 m (V-E)) / hbar.
Four fixtures use normalized units m=0.5 and hbar=1, with kappa*a values 0.5, 0.5, 1, 0.5. This verifies arithmetic and implementation only, not calibrated physical inputs or experimental transmission.

## Heavy pixels
Parameters: width=16, height=16, base_intensity=0.5, spatial_frequency_x=3, spatial_frequency_y=5, phase_offset=0, phase_weight=0.25, quantization_levels=256. Each synthetic pixel has coordinates, intensity, quantized value, phase and weight. Not recovered image data or detector output.

## UHA-01 harmonic
Parameters: amplitude=1, fundamental_hz=1, second_harmonic_ratio=0.25, phase=0, sample_rate=64 Hz, duration=1 s, offset=0. Output sums a sinusoidal fundamental and second harmonic. UHA-01 is retained as the user's label; acronym expansion and canonical historical parameters were not recovered. Defaults are illustrative.

## Gyroid topologies
Classical periodic implicit field on normalized [0,1]^3:
g(x,y,z)=sin(2 pi x)cos(2 pi y)+sin(2 pi y)cos(2 pi z)+sin(2 pi z)cos(2 pi x).
Scanner reports positive, negative and near-surface voxel counts at iso-levels -0.5, 0, +0.5. It does not calculate homology, prove connectedness, infer physical material, or establish a quantum field.

## Tuesday Questions canon
See tuesday_questions_canon.json. Repository search and prior-conversation retrieval did not recover original questions. Index is intentionally empty rather than filled with invented canon. Complete it only with verbatim question text and traceable source/date/author.

## Reproduce
From this directory:
python -m unittest -v test_models.py
Four tunneling tests alone:
python -m unittest -v test_models.TunnelingArithmeticTests
All models are deterministic classical computations. No quantum hardware, quantum advantage, physical validation, deployment, network access, telemetry or external data collection is used.


## Quantum-advantage hunt: preregistered benchmark (design, not result)

The owner's framing that reality is quantum underneath is recorded as his framing. The empirical verdict is separate: **quantum advantage is not demonstrated**.

Four application-shaped synthetic QUBOs are included: council consensus (8 binary variables), ledger recovery (6), PBPK scalar parameter fit (3), and 3x3 topology assignment (9). These are benchmark fixtures, not production records or validated domain models.

Equal-budget heuristic methods are compared on the exact same objective and seed:
- Classical baselines: randomized single-bit descent and single-replica classical simulated annealing; report the best objective score of the two.
- Candidate: four-replica simulated-annealing emulation. It is entirely classical and is labeled quantum-inspired; no qubits, quantum circuit, or physical annealer are used.
- Exact exhaustive enumeration is reported separately as a small-instance optimality oracle, not as an equal-budget competitor.

Default parameters: seed 20261219; 4,096 objective evaluations per heuristic per instance; 4 replicas; temperature 3.0 to 0.05. The machine-readable preregistration is `advantage_preregistration.json`.

**Gates fixed before results:** minimum 30 published seeds per instance for confirmation; report objective, feasibility, exact gap, mean, standard deviation, worst case, end-to-end runtime and all resources; require at least 10% improvement in the preregistered quality-time metric with 95% confidence and no feasibility/resource regression; require independent replication. Failing a gate is a useful negative result, not a failure of the research process.

**Status of this separate four-replica benchmark:** 0 executions; it is distinct from the exact-statevector scaling benchmark below. It remains an unrun design, with no hardware or advantage claim.

Methodology references:
- IBM Quantum Optimization Benchmarking Library emphasizes solution quality, wall time, and all classical/quantum resources, with MIP and QUBO formulations: https://www.ibm.com/quantum/blog/quantum-optimization-benchmarking
- Bucher et al., *Towards Robust Benchmarking of Quantum Optimization Algorithms*, recommends application-appropriate solvers, hard instances, holistic metrics, and equitable hyperparameter budgets: https://arxiv.org/abs/2405.07624
- *The Quantum Optimization Benchmarking Library*, Nature Computational Science (2026), provides model-independent optimization classes and reference records: https://www.nature.com/articles/s43588-026-00991-1
- QAOA vs strong classical solvers on MaxCut illustrates why quality and runtime must both be measured: https://www.nature.com/articles/s41534-023-00718-4

Reproduce the design tests from this directory:
`python -m unittest -v test_benchmark.py`


Classical-baseline limitation: this first suite compares two matched-budget generic heuristics and an exact oracle on small synthetic QUBOs. It does **not** yet compare against best-in-class production solvers. A confirmatory production-scale round must add the strongest appropriate CP-SAT/MIP, ledger constraint-recovery, PBPK optimization, and assignment/topology solvers. Current solver timing excludes import, instance construction, orchestration and external device overhead; it is not end-to-end runtime.

## Exact statevector scaling benchmark (initial screen complete; confirmatory run pending)

Three synthetic QUBO families: council consensus, topology mapping, and binary-coded parameter search. The complete initial screen executed all 45 planned rows: n=8,12,16,20,24; seeds 11,22,33; 4,096 shots and a 4,096-evaluation heuristic budget per row.

Candidate: p=1 QAOA-style **exact classical statevector emulation** (gamma=0.7, beta=0.3), two parameters, zero parameter-search evaluations, no quantum hardware. Classical comparators: best-of-eight simulated-annealing restarts plus greedy one-bit polish (4,096 evaluations, three configuration parameters), and exact exhaustive enumeration of all 2^n states (zero tunable parameters).

### Initial-screen measurements

Wall times are median seconds across the three seeds in each cell. Candidate gap is the mean objective gap above the exact classical optimum; lower is better.

| Family | n | Statevector median (s) | Heuristic median (s) | Exact median (s) | Candidate mean gap |
|---|---:|---:|---:|---:|---:|
| Council consensus | 8 | 0.025455 | 0.016950 | 0.000731 | 0.599651 |
| Council consensus | 12 | 0.029903 | 0.025515 | 0.000262 | 1.275624 |
| Council consensus | 16 | 0.083953 | 0.032920 | 0.002467 | 2.778346 |
| Council consensus | 20 | 0.486611 | 0.036834 | 0.077328 | 4.164485 |
| Council consensus | 24 | 7.680849 | 0.045554 | 1.215493 | 5.423988 |
| Topology mapping | 8 | 0.021561 | 0.019271 | 0.000197 | 0.000000 |
| Topology mapping | 12 | 0.022593 | 0.017039 | 0.000600 | 0.338970 |
| Topology mapping | 16 | 0.069298 | 0.030820 | 0.003197 | 0.800916 |
| Topology mapping | 20 | 0.466811 | 0.031587 | 0.068499 | 1.440485 |
| Topology mapping | 24 | 7.077133 | 0.035656 | 0.762016 | 1.799601 |
| Parameter search | 8 | 0.021480 | 0.018922 | 0.000151 | 0.912236 |
| Parameter search | 12 | 0.020836 | 0.016561 | 0.000314 | 1.843227 |
| Parameter search | 16 | 0.067306 | 0.022223 | 0.001389 | 3.819809 |
| Parameter search | 20 | 0.449639 | 0.032728 | 0.033658 | 4.904725 |
| Parameter search | 24 | 6.127528 | 0.038665 | 0.595937 | 7.490341 |

Ternary gate across 45 rows: **42 DENY, 3 ABSTAIN, 0 ALLOW**. The classical heuristic reached the exact optimum in all 45 rows. The candidate was slower than the heuristic in 43/45 rows and slower than exhaustive enumeration in 45/45 rows. Median candidate runtime was 2.61x the heuristic and 17.08x the exact classical enumeration. No quality or runtime advantage was measured.

### Execution provenance and limits

The measurements used an optimized independent execution harness sourced from branch HEAD `ccf8719b1d108ec3afb1afc8fa74b13ba9baf950`. The QUBO energy-vector kernel was compiled with Numba and shared by the candidate and exact enumeration; JIT warm-up was excluded. The statevector mixer used an equivalent contiguous-reshape implementation, cross-checked against the branch NumPy implementation at n=8 for all three families (identical expected energy and best sampled state). **These timings are not an unmodified run of `benchmark_scaling.py`**; the implementation deviation is recorded in `scaling_results.json`.

Execution host: Linux x86_64, Python 3.13.5, NumPy 2.3.5, Numba 0.65.1, 3 logical CPUs, 6.24 GB RAM. At n=24 the statevector itself is 268,435,456 bytes; sampled process RSS increased by approximately 939.8 MB. The exact statevector computation is still classical exponential work.

The exact feature-branch checkout's Python test suite ran **33 tests: 33 passed, 0 failed** on the Windows development host. GitHub Actions run 50565592718 remains queued; its inspected workflow covers Node integration/schema checks and is not evidence that this Python benchmark ran in CI.

The initial screen is complete, but it is not confirmatory. The preregistered gate still requires at least 30 seeds per claimed family/scale cell, 95% confidence, no accuracy or feasibility regression, full resource accounting, and independent replication. The empirical verdict remains **quantum advantage not demonstrated**. A negative result is a valid characterization, not a failure.
