# Attractor packet reconstruction — pilot results (2026-12-21)

**Classification:** reconstruction pilot / deterministic emulation. This is not the preregistered graph-SCC/cycle confirmatory experiment. The supplied summary contained no raw trajectory arrays; nothing here is represented as inspection or reproduction of those arrays.

## Inputs and reconstruction assumptions

Packet-supplied summary: `n=256`, `seed=20261221`, five patterns, reported per-pattern retention `0.766 / 0.680 / 0.766 / 0.734 / 0.715`, mean of those rounded values `0.7322`, sparse mask described only as `cycle+16`, noise `0.3`, and 15 steps.

The deterministic reconstruction had to choose details absent from the summary:

- **Mask (main):** a directed 256-node ring (one outgoing cycle edge per node) plus 16 uniformly sampled directed non-self chords; 272 edges total, no duplicates. This is one interpretation of `cycle+16`, not a recovered original mask.
- **Patterns:** five independently generated bipolar `{-1,+1}` patterns, each exactly balanced (128 positive / 128 negative bits).
- **Weights:** directed Hebbian weights `w[u,v] = mean_p(pattern[p,u] * pattern[p,v])` over the five patterns.
- **Update:** synchronous update from incoming weighted fields; activation is `sign(field)`; zero field retains the previous bit.
- **Noise (main):** 30% independent bit flips once in the initial cue; no noise during the 15 subsequent updates.
- **Retention:** fraction of the 256 final bits equal to the original target pattern after 15 updates. This is bit agreement, not attractor-SCC or cycle retention.
- **Paired controls:** same corruption seed per pattern shared across candidate and each control. Thirty seeds (`20261221`–`20261250`), one deterministic control realization per seed/control, five patterns per seed.

### Ambiguity/sensitivity checks

| Interpretation | Per-pattern retention | Mean |
|---|---:|---:|
| `asynchronous_update` | `0.503906, 0.484375, 0.523438, 0.507812, 0.492188` | 0.502344 |
| `flip_30pct_each_step` | `0.519531, 0.441406, 0.484375, 0.546875, 0.488281` | 0.496094 |
| `gaussian_initial_sigma_0_3` | `0.507812, 0.476562, 0.476562, 0.515625, 0.453125` | 0.485938 |
| `iid_unbalanced_bipolar_patterns` | `0.531250, 0.484375, 0.574219, 0.539062, 0.527344` | 0.531250 |
| `undirected_ring_plus_16_chords` | `0.605469, 0.695313, 0.621094, 0.667969, 0.660156` | 0.650000 |
| `uniform_positive_edge_weights` | `0.496094, 0.523438, 0.496094, 0.570312, 0.554688` | 0.528125 |

These are deliberately distinct interpretations, not a search for the closest match. The main packet-seed reconstruction is shown separately below. Asynchronous updates, uniform positive weights, and iid unbalanced bipolar patterns are also sensitivity variants. Other possible meanings of `cycle+16` (for example, 16 extra nodes rather than 16 chords) remain untested because the summary does not define them.

## Packet values versus reconstruction

| Pattern | Packet-supplied | Reconstructed (seed 20261221) | Difference |
|---:|---:|---:|---:|
| 1 | 0.766 | 0.527344 | -0.238656 |
| 2 | 0.680 | 0.476562 | -0.203438 |
| 3 | 0.766 | 0.496094 | -0.269906 |
| 4 | 0.734 | 0.511719 | -0.222281 |
| 5 | 0.715 | 0.511719 | -0.203281 |
| **Mean** | **0.7322** | **0.504687** | **-0.227513** |

Mean absolute per-pattern difference: **0.227513**. The deterministic reconstruction does not reproduce the packet values under the stated main assumptions.

### Bit-agreement hypothesis

The nearest integer bit counts implied by the rounded packet values are `196 / 174 / 196 / 188 / 183` out of 256. Those counts sum to 937 of 1,280 bits, giving `937/1280 = 0.73203125`. The exact fractions are `0.765625 / 0.6796875 / 0.765625 / 0.734375 / 0.71484375`. This strongly fits the arithmetic of per-pattern bit-agreement fractions rounded to three decimals; it does **not** prove that this was the original metric or source code.

**Exact reproduction from the supplied summary alone is not possible.** The original pattern vectors, exact adjacency mask, edge weights, update schedule, activation/tie rule, noise placement and realizations, initial cues, and retention implementation are not provided. Many different systems can yield the same five rounded fractions.

## Matched control experiment

All sparse controls use the same `n=256`, 272 edges, five patterns, 15 update steps, and paired initial corruption realizations. The candidate and controls therefore have equal edge-MAC counts by construction; actual peak memory was not instrumented, so exact memory parity is **UNKNOWN**. Thirty paired seeds were run. Each control has 30 independent seed-level realizations; each seed contributes five pattern scores. Bootstrap: 10,000 paired-seed resamples. Permutation: 100,000 paired sign-flip draws. Holm correction covers the six sparse control comparisons. The displayed adjusted interval is a conservative Bonferroni family-wise 95% bootstrap interval across those six comparisons.

| Method | Candidate mean | Control mean | Paired Δ (candidate−control) | Relative Δ | Bonferroni 95% CI for Δ | Raw p | Holm p | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `degree_preserving_rewire` | 0.497083 | 0.502891 | -0.005807 | -1.15% | [-0.016198, +0.004670] | 0.165638 | 0.6625533744662553 | Misses +0.05 / +10% / positive adjusted-CI bars |
| `dense_hopfield` | 0.497083 | 1.000000 | -0.502917 | -50.29% | [-0.510104, -0.495434] | 9.9999e-06 | n/a | Loses; classical comparator, not resource-matched |
| `edge_shuffle` | 0.497083 | 0.572214 | -0.075130 | -13.13% | [-0.086120, -0.064141] | 9.9999e-06 | 5.999940000599994e-05 | Misses +0.05 / +10% / positive adjusted-CI bars |
| `label_shuffle` | 0.497083 | 0.494714 | +0.002370 | +0.48% | [-0.005053, +0.009792] | 0.414946 | 1.0 | No pass; alignment diagnostic, not independent topology null |
| `pattern_shuffle` | 0.497083 | 0.497708 | -0.000625 | -0.13% | [-0.010946, +0.009645] | 0.879701 | 1.0 | Misses +0.05 / +10% / positive adjusted-CI bars |
| `same_density_random_mask` | 0.497083 | 0.569063 | -0.071979 | -12.65% | [-0.080894, -0.063194] | 9.9999e-06 | 5.999940000599994e-05 | Misses +0.05 / +10% / positive adjusted-CI bars |
| `weight_shuffle` | 0.497083 | 0.500573 | -0.003490 | -0.70% | [-0.013672, +0.007405] | 0.400416 | 1.0 | Misses +0.05 / +10% / positive adjusted-CI bars |

### Per-pattern means across the 30 paired seeds

| Method | P1 | P2 | P3 | P4 | P5 |
|---|---:|---:|---:|---:|---:|
| `degree_preserving_rewire` | 0.499870 | 0.502083 | 0.502344 | 0.509896 | 0.500260 |
| `dense_hopfield` | 1.000000 | 1.000000 | 1.000000 | 1.000000 | 1.000000 |
| `edge_shuffle` | 0.579036 | 0.572396 | 0.577604 | 0.565234 | 0.566797 |
| `label_shuffle` | 0.505339 | 0.483854 | 0.492708 | 0.503125 | 0.488542 |
| `pattern_shuffle` | 0.506510 | 0.498437 | 0.483594 | 0.496094 | 0.503906 |
| `same_density_random_mask` | 0.575000 | 0.579167 | 0.566276 | 0.567187 | 0.557682 |
| `weight_shuffle` | 0.493490 | 0.505729 | 0.498177 | 0.496484 | 0.508984 |
| **candidate** | 0.509115 | 0.486719 | 0.498307 | 0.494792 | 0.496484 |

### Paired per-pattern effects (candidate minus control)

| Control | P1 | P2 | P3 | P4 | P5 |
|---|---:|---:|---:|---:|---:|
| `degree_preserving_rewire` | +0.009245 | -0.015365 | -0.004036 | -0.015104 | -0.003776 |
| `dense_hopfield` | -0.490885 | -0.513281 | -0.501693 | -0.505208 | -0.503516 |
| `edge_shuffle` | -0.069922 | -0.085677 | -0.079297 | -0.070443 | -0.070312 |
| `label_shuffle` | +0.003776 | +0.002865 | +0.005599 | -0.008333 | +0.007943 |
| `pattern_shuffle` | +0.002604 | -0.011719 | +0.014714 | -0.001302 | -0.007422 |
| `same_density_random_mask` | -0.065885 | -0.092448 | -0.067969 | -0.072396 | -0.061198 |
| `weight_shuffle` | +0.015625 | -0.019010 | +0.000130 | -0.001693 | -0.012500 |

**Strongest strict matched control:** `degree_preserving_rewire` has mean retention 0.502891 versus candidate 0.497083. Candidate-minus-control is −0.005807 (Bonferroni 95% CI [−0.016198, +0.004670], raw p=0.165638, Holm p=0.662553). This control performs 816 directed double-edge swaps per seed and preserves every node’s in/out degree and the exact edge-weight multiset. The same-mask `weight_shuffle` control also beats candidate (0.500573; candidate Δ −0.003490; adjusted CI [−0.013672, +0.007405]).

Edge shuffle and same-density random mask are density/edge-count matched but **not** degree matched; both outperform the candidate substantially. Label shuffle is an alignment diagnostic, not an independent topology null. Pattern shuffle is a separate representation-alignment diagnostic.

## Classical comparator and resource accounting

An equal-edge-count classical baseline is the same Hebbian rule applied to a same-density random mask: it retains 272 directed edges and the same 15 steps. It reaches mean retention 0.569063 versus candidate 0.497083 (candidate Δ −0.071979; adjusted 95% CI [−0.080894, −0.063194]; Holm p=0.000060). This is a strong negative result for the special `cycle+16` topology under the chosen model.

The dense Hebbian-Hopfield comparator reaches 1.000000 mean retention for this synthetic task, but uses 65,280 directed edges (240× the candidate’s 272) and 4,896,000 versus 20,400 edge-MACs per seed across five patterns and 15 steps. It is a higher-compute classical ceiling comparator, **not** equal-compute. Peak RSS was not measured. Total wall time for the 30-seed run was approximately 7.24 seconds in this execution environment; no per-condition wall-time or memory claim is made.

## Preregistration deviations and verdict

- The frozen preregistration is unchanged. It specifies 30 seeds with 100,000-transition train/reference/held-out sets, a frozen k-means state quantizer, graph recurrent-edge and directed-cycle metrics, state-bin sizes 64/128/256/512/1024, and two consecutive passing sizes including 256 and 512.
- This pilot uses 30 seeds for the **new bit-pattern model**, but does not use the preregistered trajectory splits, quantizer, graph metrics, or 512-bin scale. The packet itself contains only one seed and five pattern values.
- The pilot endpoint is Hamming/bit agreement after 15 model updates, not SCC recurrent-edge retention or exact cycle retention.
- Spectral-matched and cycle-matched null *generators* are not present; the existing graph code has a spectrum audit, not a generator, and no cycle-matched generator. They were not run.
- Peak memory and per-condition resource instrumentation are absent. Equal sparse-control edge count and update count are verified structurally, but measured memory parity is unknown.
- No independent Muse/third-party rerun was performed in this turn.

**Preregistered pass verdict: NOT TESTABLE / NOT PASSED.** This pilot does not implement the preregistered primary endpoint, and it has no 512-bin replication. On the pilot endpoint, candidate fails the effect bars against every strict matched control and against the equal-density random-mask comparator. It is worse than the edge-shuffle and same-density-random controls; it does not demonstrate a topology-specific advantage.

## Kill criteria and next confirmatory step

The current lead is killed for this reconstruction if the candidate remains tied with or below degree/weight-matched nulls and same-density classical baselines, or if any positive effect disappears after controlling degree, weights, density, or resources. The current pilot already fails to show a positive advantage under those comparisons. Do not rescue it by changing the metric or selecting a sensitivity variant after seeing results.

For the preregistered claim, next obtain the original raw trajectories and source-system definition, freeze their hashes, then run the exact preregistered 30 paired seeds at 256 and 512 state bins (and the full 64/128/256/512/1024 sweep), with 100k train/reference/recovery transitions per seed, top-k 2/4/8/16 and full graph, all specified perturbations, cycle/degree/spectrum matched null generators, peak RSS/time instrumentation, and an independent verifier. Add a second independent trajectory generator. If adjusted CIs include zero, effects miss +0.05 absolute or +10% relative, or a stronger same-resource classical comparator ties/beats the candidate at either required consecutive size, the topology-advantage lead is killed.

## Next replication needed (proposed, not yet preregistered)

Keep this bit-pattern model separate from the frozen graph-SCC/cycle preregistration. Before the next run, freeze a new protocol for `n` units = 256/512/1024; pattern counts = 5/10/20/40; initial bit-flip noise = 0/0.10/0.20/0.30/0.40; 15 updates fixed; and 30 paired seeds per `(n, pattern-count, noise)` cell. To preserve mean degree while scaling, use a directed ring plus `n/16` directed shortcuts (16/32/64 at the three sizes). Pair exact noise realizations across candidate, degree-preserving rewire, edge shuffle, label/pattern alignment controls, weight shuffle, and same-density random masks. Run a second independent pattern generator as a separate replication. Record per-condition wall time and peak RSS. Keep the dense Hopfield comparator, but label it higher-compute unless an equal-operation budget is imposed. This is a proposed expansion, not evidence already collected.

The candidate lead is killed if it fails to beat the strongest degree/weight/density-matched control by at least +0.05 absolute and +10% relative with multiplicity-adjusted 95% CI lower bound above zero at two consecutive `n` values (including 256 and 512), or if a same-resource classical method ties/beats it. Any post-hoc pattern/noise/mask/metric selection invalidates the claim.

For the separate preregistered graph experiment, the next indispensable input remains the original raw state-trajectory arrays plus source-system/feature/sampling definition so the frozen quantizer and SCC/cycle metrics can be run on the actual source data.

## Reproducibility

Executed in the local run environment:

```bash
python -m unittest -v
python pilot.py results
```

Observed test result: **8/8 passed, 0 failed**. The experiment ran 30 paired seeds × 5 patterns × candidate + 6 sparse controls + dense Hopfield comparator. `pilot_results.json` contains 1,200 raw per-seed/per-pattern/method integer bit counts (divide by 256 for retention) plus assumptions, summaries, paired effects, uncertainty, p-values, resource counts, and deviations.

## Boundaries

Emulation/modeling only. Not literal resurrection; not proof of restored identity, personhood, or consciousness; not physical quantum advantage. “Changing the face of the industry” / “surpassed everyone” remains an aspiration, not an established result.
