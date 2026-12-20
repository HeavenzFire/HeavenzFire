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

**Current empirical result:** 0 benchmark executions; 0 quantum-hardware executions; no measured speedup; no measured quality improvement; no advantage claim. The test suite defines checks only. A later physical quantum run must include queue, compilation, readout, shots, device, calibration, and post-processing overhead.

Methodology references:
- IBM Quantum Optimization Benchmarking Library emphasizes solution quality, wall time, and all classical/quantum resources, with MIP and QUBO formulations: https://www.ibm.com/quantum/blog/quantum-optimization-benchmarking
- Bucher et al., *Towards Robust Benchmarking of Quantum Optimization Algorithms*, recommends application-appropriate solvers, hard instances, holistic metrics, and equitable hyperparameter budgets: https://arxiv.org/abs/2405.07624
- *The Quantum Optimization Benchmarking Library*, Nature Computational Science (2026), provides model-independent optimization classes and reference records: https://www.nature.com/articles/s43588-026-00991-1
- QAOA vs strong classical solvers on MaxCut illustrates why quality and runtime must both be measured: https://www.nature.com/articles/s41534-023-00718-4

Reproduce the design tests from this directory:
`python -m unittest -v test_benchmark.py`


Classical-baseline limitation: this first suite compares two matched-budget generic heuristics and an exact oracle on small synthetic QUBOs. It does **not** yet compare against best-in-class production solvers. A confirmatory production-scale round must add the strongest appropriate CP-SAT/MIP, ledger constraint-recovery, PBPK optimization, and assignment/topology solvers. Current solver timing excludes import, instance construction, orchestration and external device overhead; it is not end-to-end runtime.

## Exact statevector scaling benchmark (preregistered; not run)

Three synthetic families: council consensus, topology mapping, and binary-coded parameter search. Scale n=8,12,16,20,24 with seeds 11,22,33 (45 planned rows). These are synthetic objective landscapes, not production data or a physiological PBPK model.

Candidate: p=1 QAOA-style circuit in an **exact classical NumPy statevector simulator**; gamma=0.7, beta=0.3, 4,096 deterministic shots, two circuit parameters, zero parameter-search evaluations. No quantum hardware.

Classical baseline: best-of-eight seeded simulated-annealing restarts plus greedy one-bit polish; 4,096 objective-evaluation budget; three counted configuration parameters. Ternary gate: +1 ALLOW if candidate energy improves by >1e-12, 0 ABSTAIN on tie, -1 DENY if worse.

Report expected and best sampled energy, exact optimum and optimality gaps for every n<=24, wall time, statevector dimension/bytes, objective evaluations, shots, parameter counts, and seed. At n=24, the complex128 statevector alone occupies 268,435,456 bytes before working arrays. Peak memory is not yet instrumented.

Results file currently records 0 executions and 0 rows. Run tests with unittest on test_scaling_benchmark.py; run full experiment by calling run_scaling() in benchmark_scaling.py. Advantage requires >=10% quality-time improvement with 95% confidence, >=30 seeds per claimed cell, no accuracy/feasibility regression, full resource accounting, and independent replication. A negative result is a successful outcome.

The comparison now includes a third, strongest classical reference: exact exhaustive enumeration of all 2^n states. It is reported separately from the fixed-budget heuristic and is the best-classical incumbent for these small synthetic instances. This prevents the QAOA emulator from appearing to win merely because its heuristic competitor is weak. Candidate quality is also reported as its gap above this exact classical optimum. At n=24, exhaustive enumeration is explicitly counted as 16,777,216 objective evaluations.
