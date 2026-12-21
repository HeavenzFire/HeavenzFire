# HeavenzFire many-body quantum-advantage hunt — preregistration

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.  
**Status:** protocol frozen for confirmatory study; no experiment results claimed.

## Research question
Does a candidate quantum-state preparation and measurement method produce a more accurate ground-state estimate or more useful samples, at lower total resource cost, than strong classical controls on a frustrated interacting spin chain?

Pure-NumPy is classical emulation. It cannot demonstrate physical quantum advantage. The software phase validates the Hamiltonian, exact reference, sampling metrics, and classical controls. A hardware-advantage claim remains blocked until a real device is tested with complete resource accounting.

## Model
Open-boundary, disordered frustrated XXZ chain:

H = -Σ Jxy[i](X_i X_{i+1}+Y_i Y_{i+1})/2
    +Σ Jz[i] Z_i Z_{i+1}
    +Σ K[i] Z_i Z_{i+2}
    +Σ h[i] Z_i.

The XY exchange is noncommuting with the Z interactions. The next-nearest-neighbor term introduces frustration. Couplings are seeded, weakly disordered, and recorded per instance. The shuffled control independently permutes each coupling array while preserving its exact multiset.

Nominal values: Jxy=1.0, Jz=1.2, K=0.35, staggered field magnitude h=0.17; nearest-bond jitter 0.05, next-nearest jitter 0.03, field jitter 0.02. Open boundaries. Sizes n=8,10,12,14. Seeds 1000–1029. Structured and shuffled instances for every (n, seed): 240 cells.

## Candidate fixed before confirmatory runs
The software candidate is a depth-2 Hamiltonian variational ansatz (HVA-p2) in a pure-NumPy statevector emulator: initialize |0...0>, apply one global RY layer, then two repetitions of (nearest-neighbor XY-exchange layer, nearest- and next-nearest-neighbor ZZ layer, longitudinal-Z layer). Each operator family uses one shared angle per layer, giving seven real parameters total. Initialize angles from a seeded uniform distribution on [-0.1, 0.1]. Optimize expected energy with deterministic coordinate-pattern search and a hard cap of 4,096 objective evaluations per seed/instance. Reuse the optimized state for the preregistered Z-basis sampling task. Report all optimizer evaluations and statevector memory/time.

This is an algorithm candidate under classical emulation, not a quantum processor. A later physical-device study must freeze transpilation, native gates, depth, shots, and calibration before collecting device results. No post-result ansatz changes count as confirmatory.

## Tasks and controls
1. Ground-state energy: candidate E0 and absolute error against converged matrix-free Lanczos.
2. Ground-state quality: fidelity when a normalized candidate state exists; otherwise report energy and correlator error separately. Never infer fidelity from energy alone.
3. Sampling: compare candidate Z-basis bitstrings against exact ground-state probabilities. Report full-distribution total-variation distance where available and all one-/two-site marginals. Fixed shots: 1,024 / 4,096 / 16,384.
4. Exact reference: fully reorthogonalized matrix-free Lanczos in pure NumPy. Report residual and convergence; nonconverged reference invalidates that cell.
5. MPS control: two-site finite-DMRG, open-boundary MPS, bond dimensions 4,8,16,32, at most 20 sweeps, deterministic product-state initialization per seed. Report discarded weight, sweeps, energy, runtime, peak memory, convergence. This comparator is required but not implemented in this initial protocol commit; no results may be reported until independently implemented and tested.
6. Shuffled control: same coefficient arrays and seed, independently permuted within each interaction range. Never compare different coefficient multisets.
7. Null controls: zero-interaction product limit, zero-field symmetry check, randomized bitstring baseline. Retain every null.

## Fairness and preregistered gates
- Freeze model, seeds, tolerances, shot counts, solver budgets, and metrics before confirmatory runs.
- Run methods on the same host for software-only timing; report CPU, cores, RAM, OS, Python, NumPy, thread settings, and peak RSS.
- Separate algorithm time from setup, optimizer, sampling, measurement, and post-processing. No selective warm-up exclusion.
- Exact reference residual must be <=1e-10 or the cell is ABSTAIN.
- MPS must converge at a stated bond dimension; otherwise report its best bound and mark comparator incomplete.
- Candidate energy error <=1e-3 model units; 95% paired-seed bootstrap CI for improvement over the best converged classical control must exclude zero at BOTH largest sizes n=12 and n=14.
- Candidate sampling must improve the preregistered mean marginal-error metric by >=10% versus the best converged classical control, with 95% paired-seed bootstrap CI excluding zero at both n=12 and n=14.
- No gate passes if normalization fails, exact reference fails, MPS is absent/unconverged, or any resource category is omitted.
- Software-only NumPy wins are algorithmic results, not quantum advantage. A physical quantum-advantage claim additionally requires real-device execution and end-to-end accounting for queue, compilation, calibration, shots, readout, mitigation, failures, and cost, plus independent replication.
- Primary analysis paired by seed and size. 10,000 paired bootstrap resamples, PRNG seed 20261220. Publish raw per-cell data and intervals. No post-hoc seed removal.

## Ternary decision
+1 ALLOW = all preregistered software quality/sampling gates pass and all controls/resources are complete. This permits only the bounded statement "candidate algorithm outperformed tested classical controls on this benchmark." It does not permit a physical quantum-advantage claim without hardware evidence.

0 ABSTAIN = missing comparator, failed convergence, insufficient samples, incomplete resource accounting, or confidence interval crossing zero.

-1 DENY = candidate is worse than or statistically indistinguishable from controls under thresholds, or any validity check fails.

A NULL is a result. Report it without tuning the benchmark after seeing outcomes.

## Implementation status
- Hamiltonian and deterministic instance generation: included in spin_chain.py.
- Matrix-free Lanczos reference and exact Z-basis sampling: included in spin_chain.py.
- MPS/DMRG: not included; required before confirmatory execution.
- Candidate circuit/backend: not included; no hardware claim.
- Confirmatory runs: 0.
- Quantum advantage: not demonstrated.

## Reproduction
Requires Python 3.11+ and NumPy only. No Qiskit, SciPy, Numba, network calls, telemetry, or external service.

    python -m unittest -v labs.quantum_manybody.test_spin_chain

Tests validate the Hamiltonian against explicit small matrices, Hermiticity, and Lanczos against dense diagonalization on small systems. Passing software tests is not an experimental result.
