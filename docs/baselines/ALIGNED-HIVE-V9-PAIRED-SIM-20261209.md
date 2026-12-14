# Aligned Hive v9 — Paired Synthetic Simulation

**Status:** CI-passed synthetic simulation; not a production benchmark  
**Seed:** `369963`  
**Tasks:** 2,000 per strategy  
**Benchmark commit:** `aa8dbefde44a8cef091dde10582216a25b42ea9d`  
**Workflow:** https://github.com/HeavenzFire/HeavenzFire/actions/runs/48383638052  
**Artifact:** `hive-v9-paired-sim-28463be734af33d52621c77597005b262306c643`  
**Artifact ID:** `16324194630`  
**Artifact digest:** `sha256:3ec9d7c210c59ca82dd2d7af04c7ad4df2c1908d38cae0d47995163074cd053c`

## Paired workload controls

Both strategies received the same 2,000 task features, the same per-worker success matrix, the same policy, and a three-attempt failover budget. Seven repetitions were run; the displayed runtime is the median of the measured runs.

## Results

| Metric | Aligned v9 | Gossip + ACO + immune + auction + cellular automata |
|---|---:|---:|
| Accuracy after retries | 1.000 | 1.000 |
| Errors remaining | 0 | 0 |
| Simulated cost units | 4,043 | 45,000.8 |
| Simulated cost / correct | 2.0215 | 22.5004 |
| Median single-process runtime | 9.105 ms | 2.127 ms |
| Failovers | 64 | 75 |
| Additional diagnostics | 322 d=5 selections; 106 noisy-only quorums | 297 immune detector hits; 200 gossip-known entries |

## Interpretation

- Accuracy is tied at 100% **after retries** in this particular deterministic workload. This does not show better raw worker accuracy or robustness outside the fixture.
- The explicit simulated operation-cost model assigns v9 2.0215 cost units per correct task versus 22.5004 for the combined alternative. This is a model output, not measured CPU cycles, energy, bandwidth, or money. Its weights and the simplified comparator require independent calibration before any efficiency claim.
- The alternative completed the JavaScript simulation faster: 2.127 ms versus 9.105 ms. **V9 did not win on runtime.**
- V9 used d=5 surface mode on 322 tasks and d=1 on the remainder, rather than paying the larger distance on every task.
- BBR queued work is drained in the simulation; queued tasks are not treated as drops.
- Both strategies use the same three-attempt failover budget.

## Evidence boundaries

The alternative is a simplified combined comparator, not separately tuned best-in-class implementations of gossip, ACO, immune learning, auctions, and cellular automata. The fixture is synthetic and does not reproduce the user's external v7/v8 artifacts. The cost model is hand-authored simulated units. There is no measured energy, real network loss, multi-process contention, multi-host scaling, or production telemetry. The 100% post-retry accuracy is specific to this workload.

**Conclusion:** The current test demonstrates policy parity and a lower *modeled* cost under the chosen cost weights, but it does not demonstrate a real-world performance or energy advantage. The measured JS runtime is slower for v9. Further calibrated, independent benchmarking is required.
