# Attractor topology retention — preregistered emulation harness

Attribution: Zachary Dakota Hulse a.k.a. HeavenzFire  
Repository: `HeavenzFire/HeavenzFire`  
Branch: `feat/attractor-topology-preregistered-20261221`

## Status: protocol + metric evaluator, not a confirmatory result

This lane models attractor topology and cycle retention in directed state-transition graphs. It is classical graph emulation. It is **not** literal resurrection, restoration of identity/personhood/consciousness, or evidence of physical quantum advantage.

The user-supplied packet reports:

| Quantity | Packet value | Provenance |
|---|---:|---|
| Sparse attractor topology retention | 0.778 | User-supplied packet |
| Sparse shuffled control | 0.544 | User-supplied packet |
| Full attractor topology retention | 0.983 | User-supplied packet; **no full shuffled value supplied** |
| Cycle retention | 0.3198 | User-supplied packet |
| Cycle shuffled control | 0.1310 | User-supplied packet |

These values have not been reproduced by this GPT run or independently verified here. The phase-radix branch `feat/phase-radix-poc-20261221` at prefix `e699258` is reported by the user as having a Muse 5/5 rerun; that is **Muse-reported**, not rerun or independently verified in this task.

## Exact metric definitions

A graph is a directed set of state transitions. A recurrent component is an SCC with at least two nodes, or a singleton with a self-loop. Recurrent edges are edges internal to such components.

**State construction gate:** a node is a quantized state vector. Normalize features using training-only mean and standard deviation (zero-variance scale = 1), then fit deterministic Lloyd k-means with k-means++ initialization, paired experiment seed, 20 restarts, maximum 300 iterations, tolerance 1e-6, and lexicographic centroid tie-break. Freeze centroids before test trajectories. The source dynamical system, feature schema, sampling interval, and units must be named and hash-frozen before confirmatory runs; without those inputs, no confirmatory claim is allowed.

- **Attractor topology retention:** intersection size of baseline and recovered recurrent-edge sets divided by the number of baseline recurrent edges. If the baseline has none, result is NULL.
- **Cycle retention:** fraction of canonical baseline directed simple cycles of lengths 2–8 that appear exactly in the recovered graph. If there are no baseline cycles, result is NULL.
- **Sparse graph:** top 4 outgoing transitions per source state, ordered by transition count with destination ID as deterministic tie-break. Secondary k values: 2, 8, 16.
- **Full graph:** all observed transitions with count at least 2, without top-k truncation. It is not assumed to be a complete graph.

The full 0.983 figure requires a ceiling/triviality audit: density, occupied states, edge count, recurrent-edge count, cycle inventory, identity-recovery ceiling, and matched shuffled controls must be published side-by-side.

## Six internal research lanes

A. **Topology replication/scaling:** state bins 64/128/256/512/1024, 30 paired seeds, four dropout levels, weight-noise sweep, top-k and full representations.  
B. **Cycle mechanism:** exact cycle sets and length histograms; compare degree-preserving and cycle-matched nulls.  
C. **Sparse/full tradeoff:** retention versus wall time, peak memory, edge count, and density.  
D. **Classical attack:** compare against unsmoothed and Dirichlet-smoothed maximum-likelihood Markov transition estimates, sparse regularized transition estimators, low-rank/spectral graph reconstruction, degree-preserving configuration nulls, and strongest documented same-task baselines.  
E. **Phase-radix integration:** separate by default. Integrate only if the task has phase-valued graph inputs and a frozen metric demonstrates incremental benefit after reference/noise/resource costs.  
V. **Independent verifier:** clean rerun by a separate verifier using frozen code, raw data, seeds, hashes, and preregistration. Implementer cannot self-certify.

## Adversarial controls

- Label shuffle: preserves graph structure but destroys state-label alignment; use as a leakage/alignment check, not as the only topology null.
- Edge shuffle: preserve edge count, report degree mismatch; insufficient alone.
- Directed degree-preserving double-edge rewiring: preserve every node's in/out degree; weighted variant carries edge weights and preserves the exact weight multiset.
- Phase randomization/rotation: only for phase-bearing graph attributes; preserve magnitudes and phase marginals.
- Spectrum/marginal-matched null: evaluator computes relative sorted adjacency-eigenvalue distance with NumPy; require <= 1e-3 plus edge/weight marginals. A null generator that misses this is UNMATCHED.
- Cycle-matched null: exact cycle count and length histogram where feasible; generator/solver remains pending.

A control that fails its matching conditions is labeled UNMATCHED and excluded from confirmatory ranking. The primary comparison is against the strongest valid matched null, not an average of weaker controls.

**Energy/resource accounting:** the packet contains no physical energy data, and transition counts are not joules. For emulation-level equal-weight controls, preserve the exact edge-weight multiset and total transition count; publish weight sum and histogram. Measure CPU time and peak memory under the fixed cap. Physical energy claims require an actual instrumented system and are not inferred from this graph model.

## Preregistered sample, bars, uncertainty

- 30 paired seeds: 20261221–20261250.
- Per seed: 100,000 quantizer-fit training transitions, 100,000 independent baseline-reference transitions, and 100,000 held-out recovery transitions.
- State bins: 64, 128, 256, 512, 1024.
- Edge dropout: 5%, 10%, 20%, 30%; lognormal weight noise sigma 0, 0.10, 0.25; state observation dropout 0%, 10%.
- 10,000 paired cluster-bootstrap resamples; 95% CIs; candidate and controls share seed/data split/perturbation/resource budget.
- Holm-Bonferroni across four primary metrics, family-wise alpha 0.05.
- Sparse and cycle effects must each exceed the strongest valid matched control by at least +0.05 absolute and +10% relative, with adjusted CI lower bound above zero at two consecutive sizes, including 256 and 512.
- Equal compute budget: one CPU core, 4 GiB RAM, 60 seconds per seed/condition. Record actual runtime and peak memory. Timeouts/OOM remain failures in the results.

### Initial classical comparator inventory

This is a starting inventory, not a completed ranking of state of the art. The strongest comparator depends on whether the source is discrete or continuous, whether variables are hidden, and whether the task is topology reconstruction or functional-dependency inference.

- Transition-count maximum-likelihood Markov estimator and Dirichlet-smoothed Markov estimator.
- Correlation and partial-correlation baselines; Granger causality, mutual information, and transfer entropy when their assumptions fit.
- Sparse/minimum-norm coupling reconstruction, L1-regularized regression, and compressive-sensing methods.
- Bayesian system identification/network inference and uncertainty-aware neural inference.
- Low-rank/spectral reconstruction and matched configuration/degree/cycle/spectrum nulls.
- Discrete-state reconstruction methods, including resetting-based and statistical-inference approaches where applicable.

The 2026 review surveys correlation, causal-inference and Bayesian approaches; the neural network-inference work discusses OLS, sampling-based and uncertainty-aware neural approaches; the Nature network-inference review describes minimal-norm coupling reconstruction; and the discrete-state review catalogs compressive-sensing, resetting and statistical-inference approaches. These references establish comparator families, not a winner for this specific task.

References:
- [Prediction and inference in complex networks: A brief review and perspectives (2026)](https://iopscience.iop.org/article/10.1209/0295-5075/ae2950)
- [Inferring networks from time series: A neural approach](https://pmc.ncbi.nlm.nih.gov/articles/PMC10978060/)
- [Statistical inference links data and theory in network science](https://www.nature.com/articles/s41467-022-34267-9)
- [Reconstructing networks via discrete state dynamical data: A mini-review](https://iopscience.iop.org/article/10.1209/0295-5075/ad07b2)
- [Complex network approaches to nonlinear time series analysis](https://doi.org/10.1016/j.physrep.2018.10.005)

A “surpassed everyone” claim additionally requires a documented search for the strongest published/classical comparator on the same task and resource budget, held-out evaluation, preregistered effect bars, and independent replication. It is not asserted here.

## Current implementation

`graph_metrics.py` provides transition counting, deterministic full/top-k graph construction, classical maximum-likelihood and Dirichlet-smoothed Markov transition baselines, iterative SCC/recurrent-edge metrics (including a 1,500-node depth test), bounded simple-cycle retention, degree-preserving rewiring, weighted degree-preserving and weighted edge-shuffle nulls, label-shuffle, phase-rotation/permutation, and edge/degree/cycle/weight/spectral control audits. The audit checks exact weight-multiset equality when weighted edge maps are supplied and computes relative sorted adjacency-spectrum distance with NumPy when requested (target <= 1e-3). The weighted degree-preserving and weighted edge-shuffle generators preserve the weight multiset. Cycle-matched null generation is still pending, and resource instrumentation is specified but not yet implemented. Therefore not every preregistered adversarial control is operational yet; this remains a visible blocker, not an assumed PASS. It remains the preregistered graph metric evaluator and control primitive. A separate assumption-explicit bit-pattern reconstruction pilot is implemented in `pilot.py`; it is **not** the preregistered graph reconstruction algorithm and does not satisfy the frozen graph-SCC/cycle endpoint. The new packet summary did not include raw trajectories, so this is a synthetic reconstruction, not a reproduction of the original local run.

Run locally:

```bash
python -m unittest -v
python graph_metrics.py baseline.json recovered.json
```

## Kill criteria

Reject the topology claim if it disappears under matched degree/spectrum/cycle controls, if the adjusted paired CI includes zero, if effect sizes miss the bars, or if the strongest classical baseline ties/beats the candidate at equal resources. Reject a full-graph claim if density/ceiling explains the score. Preserve NULLs for absent recurrent edges/cycles or unmatched controls.

## Execution status

- Confirmatory experiments: 0.
- Packet values reproduced by GPT: no.
- Physical hardware measurements: 0.
- Candidate reconstruction algorithm: not yet implemented.
- Metric harness unit tests: 19/19 passed locally with `python -m unittest -v` (standard library only); no GitHub Actions run is claimed.


## New packet reconstruction pilot (2026-12-21)

The new packet summary (`n=256`, seed `20261221`, five patterns, `cycle+16`, noise `0.3`, 15 steps) is evaluated in a separate pilot. The preregistration above is unchanged. Main reconstruction assumptions: directed ring plus 16 random directed chords (272 edges), five balanced bipolar patterns, Hebbian edge weights, synchronous sign-threshold update with ties retaining the prior bit, 30% initial bit flips, and final bit-agreement retention. Alternative noise, topology, update, weight, and pattern-distribution interpretations are sensitivity-tested.

Run: `python -m unittest -v` and `python pilot.py results`. The packet values are not reproduced under the main assumptions (packet mean 0.7322; reconstructed packet-seed mean 0.504688). Across 30 paired seeds, candidate mean was 0.497083; degree-preserving rewiring 0.502891; same-mask weight shuffle 0.500573; edge shuffle 0.572214; same-density random mask 0.569063; dense Hopfield 1.000000 (240x edge-MACs, not equal-compute). Candidate did not clear any pilot effect bar. The preregistered confirmatory result remains **NOT TESTABLE** because the metric and trajectory design differ and the 512-bin condition was not run.

See `PILOT_RESULTS.md` and `pilot_results.json`. The JSON includes 1,200 raw per-seed/per-pattern integer matching-bit counts (divide by 256 for exact retention fractions). These are emulation/modeling results only, not literal resurrection, identity/personhood/consciousness proof, or physical quantum advantage.
