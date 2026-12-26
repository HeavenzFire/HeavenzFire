# HF-QAVE-GMIS-001-P0 — executed pilot results

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Source commit:** `426e73ce49ec28693d400751f0f6b74ab33ea835`  
**Executed commit:** `cc0e23b9a9f119835138826b2329ba1226e55e5a`  
**Workflow run:** [51916199010](https://github.com/HeavenzFire/HeavenzFire/actions/runs/51916199010)  
**Artifact:** `heavenzfire-qave-gmis-p0`, SHA-256 `e0a943c46642f839023cd8b9ac8438d71d585a067323f64656dc6214333e86a1`

## Execution and verification

- 9 graphs executed: n=8, 12, 16; three fixed seeds per size.
- Exact MIS: 9/9 certified optimal by SciPy/HiGHS (optimal status, zero MIP gap).
- Independent exhaustive oracle: 9/9 alpha values matched.
- NumPy heuristic: 9/9 feasible and equal to certified alpha.
- QAOA p=1: classical NumPy statevector emulator only; qualifying feasible validation sample on 9/9.
- QPU executions: **0**. Hardware backend reported unavailable because no provider or credentials are configured.
- Quantum advantage: **NOT DEMONSTRATED**.

## Measured results

All timings are seconds on GitHub Actions Linux x86_64, Python 3.12.16, NumPy 2.3.5, SciPy 1.16.3 (4 reported CPUs). They are runner-specific, not local-machine estimates.

| n | k | edges | alpha(G) | NumPy size | NumPy s | exact s | exhaustive s | QAOA simulator s |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 8 | 0 | 0 | 8 | 8 | 0.006393476 | 0.000016535 | 0.000197237 | 0.151460563 |
| 8 | 1 | 1 | 7 | 7 | 0.007491072 | 0.001499112 | 0.000250899 | 0.150581299 |
| 8 | 2 | 2 | 6 | 6 | 0.007962130 | 0.001145748 | 0.000282155 | 0.146657827 |
| 12 | 0 | 5 | 8 | 8 | 0.016541419 | 0.001225608 | 0.008596596 | 1.547094951 |
| 12 | 1 | 5 | 8 | 8 | 0.016479385 | 0.001203986 | 0.008300619 | 1.448986789 |
| 12 | 2 | 5 | 8 | 8 | 0.016294677 | 0.001305089 | 0.006744603 | 1.426619663 |
| 16 | 0 | 9 | 9 | 9 | 0.029391450 | 0.001308764 | 0.613087922 | 27.716207750 |
| 16 | 1 | 7 | 11 | 11 | 0.040980689 | 0.001701489 | 0.134347493 | 32.462015534 |
| 16 | 2 | 9 | 9 | 9 | 0.042739047 | 0.001671581 | 0.348012976 | 27.729107129 |

## Frozen adjacency SHA-256

| n | k | graph seed | adjacency SHA-256 |
|---:|---:|---:|---|
| 8 | 0 | 20269226 | `15afd77dd0203111efefda996af23517eeec730a2ccea6f3517f344a0a1b3cfa` |
| 8 | 1 | 20269227 | `a5861987ca93831989a3d725451b6cd2e3974275c191dad80180e04b93d6d420` |
| 8 | 2 | 20269228 | `9a849f04c1b4b50f8a7738e965521281deb843a1a61967b5eecf54b269dab32c` |
| 12 | 0 | 20273226 | `e649fec461d3ba2330a32050259155b5d6f34722199b72b92dd221fa5ec0c5ee` |
| 12 | 1 | 20273227 | `ac67ff792856a76c48490f99ca397383bfdbbc15e12e03c24ebf1a5ef55cbde1` |
| 12 | 2 | 20273228 | `6ab9b19ec50157a0e527b41e6a931e938a0f87f3ac73a606692db50b6e1e111f` |
| 16 | 0 | 20277226 | `3d66de0e619fa1870e0185fc2dd2b592e8045e465f5872c7b24599a615b8727a` |
| 16 | 1 | 20277227 | `a5c29d297dfd61d2bf50b4d9d3284ff88af5d9254c1880376360bec07dc0b1bf` |
| 16 | 2 | 20277228 | `9191473459d56493ac391086b875dc6c452dd1e50ae9a8abb280c0476ebd7626` |

## Degeneracy / interpretation

The sampled graphs are sparse and partly degenerate for a scaling study: edge counts are 0–2 at n=8, 5 at each n=12, and 7–9 at n=16; largest connected component is at most 4 vertices. The n=8, k=0 graph is the empty graph with alpha=8. Exact classical solve is effectively instantaneous at these sizes (16.5 microseconds to 1.70 milliseconds measured); the simulator is 0.147–32.46 seconds. The pilot therefore validates reproducibility, hashing, solvers, and the simulator pipeline, but is a **NO-GO for any speedup or quantum-advantage inference**. Do not tune seeds, geometry, or edge radius after seeing these results; any harder graph family requires a separately preregistered follow-on experiment.

## QPU status

**NOT EXECUTED.** No hardware provider or credentials are configured. Simulator timings are not hardware timings. No QPU time or quantum speedup is inferred.
