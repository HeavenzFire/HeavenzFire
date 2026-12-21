# HeavenzFire Continuous R&D — quantum / photonic / topology workbench

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.  
**Branch discipline:** branch-only. No merge, spend, post, contact, or delete.  
**Status:** pre-registration and work decomposition only. No new experiment has been run in this branch.

## Baseline ledger (user-reported, not independently verified here)

| Observation | Structured / candidate | Shuffled / control | Difference | Initial interpretation |
|---|---:|---:|---:|---|
| Vortex phase-lock | 0.018 | 0.017 | +0.001 | NULL-sized observed gap; metric implementation and replicate count not yet independently checked |
| Toroidal plasmoid coherence | 0.947 | 0.946 | +0.001 | NULL-sized observed gap; metric implementation and replicate count not yet independently checked |
| Boson permanent, n=8 | 0.26 s | factorial baseline mentioned | — | Timing only; exact value, algorithm, machine, and error bound not supplied |
| Monica Free budget | 38 queries left | — | — | User-reported operational constraint; this plan does not consume it |
| Orchestration preference | service-worker swarm | — | — | User-selected execution lane; no swarm dispatched by this commit |

These are carried forward as user-supplied observations, not measurements independently reproduced by this repository. Preserve the original raw data, source revision, seeds, and host metadata when available. Do not retroactively relabel the first two gaps as discoveries.

## Research question 1 — topology versus shuffled equal-energy controls

**Question:** does topology itself produce a reproducible order/coherence effect when structured and shuffled systems have identical coefficient multisets and matched energy?

- Pair every structured instance with a control created by independently shuffling the same interaction/coupling arrays; preserve each array's exact multiset.
- Require matched Hamiltonian energy within 1e-10 absolute model units before interpreting a topology-only contrast. If exact matching is not physically possible, report energy as a covariate and ABSTAIN from a topology-only claim.
- Freeze the metric implementation and source hash before the confirmatory run. Phase-lock metric: magnitude of the complex phase order parameter, |mean(exp(i theta))|, in [0,1]. Toroidal coherence: normalized first azimuthal Fourier-mode magnitude, in [0,1], with geometry, shell selection, and normalization fixed in code and archived.
- Run 30 paired seeds per size at n=8,10,12,14. Use 10,000 paired-seed bootstrap resamples with seed 20261221.
- **Pass bar:** for each claimed metric, absolute structured-minus-shuffled improvement >=0.01, relative improvement >=10%, and the two-sided 95% paired bootstrap CI lower bound >0 at both n=12 and n=14. Report energy matching residual and all raw pairs.
- **Null:** if either largest size misses any bar, or the effect vanishes under equal-energy matching, report NULL/ABSTAIN. A tiny positive gap is not advantage.

The user-reported +0.001 differences do not meet the preregistered absolute effect-size floor.

## Research question 2 — photonic loss threshold versus MPS

**Question:** at what channel transmissivity does the photonic method cease to outperform the best converged MPS control at matched accuracy?

- Sweep transmissivity eta = 0.50, 0.55, ..., 1.00; repeat over the same frozen input/instance set.
- Compare output-state fidelity and task error at matched target accuracy <=1e-3 against an exact small-system reference.
- MPS controls: two-site finite DMRG, bond dimensions 4,8,16,32, max 20 sweeps; convergence and discarded weight recorded.
- Count end-to-end wall time, optimizer time, calibration, sampling, readout, mitigation, failures, peak memory, and measured energy if available. Never substitute wall time for joules or estimate energy from elapsed time.
- Define eta_crit as the lowest eta for which the photonic pipeline's paired median end-to-end cost is lower than the best converged MPS pipeline at matched error, with 95% paired bootstrap CI excluding zero. Require the win at eta_crit and the next higher eta; report uncertainty in eta_crit. If no such eta exists, record no crossover.
- **Pass bar:** exact reference converges, MPS converges, both methods meet the same error target, and all resource categories are recorded. Missing device or loss-calibration evidence is ABSTAIN.

No photonic loss threshold is currently established.

## Research question 3 — energy-first crossover

**Question:** does an energy-first solver pipeline cross over from MPS/exact controls as system size grows?

- Sizes n=8,10,12,14,16 where exact reference remains feasible; identical seeded instances and boundary conditions across methods.
- Primary metric: minimum absolute ground-state energy error achieved within fixed compute budgets. Secondary metrics: wall time, peak RSS, optimizer evaluations, sweeps, bond dimension, and measured joules where supported.
- Compare HVA-p2 and any photonic candidate against best converged MPS and exact reference. The best classical control is selected per size using the preregistered budget, not after looking at the candidate's result.
- **Crossover bar:** candidate reaches error <=1e-3 and has at least 20% lower end-to-end resource cost than best classical control, with paired 95% bootstrap CI excluding zero, at two consecutive sizes. Report first qualifying size; no extrapolation beyond measured sizes.
- If only runtime is measured, call it a wall-time crossover, not an energy-efficiency crossover. Missing energy meter = energy efficiency UNKNOWN.

## Research question 4 — bounded-error boson permanent

**Question:** can the candidate estimate a boson-sampling matrix permanent with a defensible bounded error, rather than merely report a runtime?

- n=8 first; expand only after the n=8 validity gate. Freeze matrix-generation distribution, complex/real convention, seeds, and numerical precision.
- Compute an independent exact reference using both Ryser and Glynn formulas; require agreement <=1e-12 absolute (or a tighter scale-aware bound for large magnitudes). A factorial-time implementation is a reference cross-check only, not the sole classical baseline.
- Candidate estimator: 10,000 independent seeded trials; report bias, RMSE, absolute error, confidence interval coverage, runtime, and memory. Retain every failed or non-finite trial.
- **Bound:** epsilon = max(1e-6, 0.01 * |permanent_exact|). Use a 99% confidence interval for the estimator mean. +1 ALLOW only if the entire interval lies inside [exact-epsilon, exact+epsilon], both exact algorithms agree, and the bound holds on every preregistered matrix instance.
- **0 ABSTAIN** if interval intersects the boundary, exact algorithms disagree, or sample/precision evidence is insufficient. **-1 DENY** if the interval lies outside the allowed range or systematic error exceeds epsilon.
- The user-reported 0.26 s at n=8 is timing-only and does not establish accuracy or advantage.

## Shared analysis and decision rules

- Freeze all source hashes, seeds, instance-generation code, metrics, resource budgets, and exclusions before confirmatory execution.
- 30 paired seeds minimum for each confirmatory condition; 10,000 paired bootstrap resamples, seed 20261221.
- Report all per-instance data, failures, convergence flags, confidence intervals, runtime distributions, and machine/software metadata.
- No selective reruns, seed exclusions, or parameter tuning after inspecting confirmatory outcomes. Exploratory changes require a new preregistration/version.
- Compare against the strongest converged classical control at matched accuracy and full end-to-end cost.
- **+1 ALLOW:** every preregistered effect-size, uncertainty, validity, and resource gate passes.
- **0 ABSTAIN:** inconclusive interval, missing comparator, unverified metric, incomplete resource accounting, or insufficient replication.
- **-1 DENY:** candidate fails the bounded-error requirement or is inferior under the preregistered matched-cost comparison.
- A NULL is a result. It is never hidden or converted into a positive claim.

## Service-worker swarm execution order

1. **Worker A — topology audit:** freeze metric source hashes, validate equal-energy structured/shuffled pairing, and test metric invariance.
2. **Worker B — photonic/MPS:** implement eta sweep and matched-accuracy resource ledger; independently validate MPS convergence.
3. **Worker C — energy crossover:** build common benchmark harness and resource capture for HVA, MPS, and exact.
4. **Worker D — permanent:** implement independent Ryser/Glynn references, estimator confidence bounds, and timing harness.
5. **Independent verifier:** re-run frozen tests, inspect raw outputs, and compare claimed versus measured. The worker that generates evidence does not certify its own result.

This is a task plan only. No external worker was contacted or dispatched; no service-worker deployment is claimed.

## Current status

- New confirmatory experiments: 0.
- New tests run in this task: 0.
- Photonic loss threshold: UNKNOWN.
- Energy-first crossover: UNKNOWN.
- Permanent bounded-error result: UNKNOWN.
- Topology advantage: NOT ESTABLISHED; existing user-reported gaps are +0.001 and treated as null-sized.
- Physical quantum advantage: NOT DEMONSTRATED.
