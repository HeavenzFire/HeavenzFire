# 144-Role Phase-Lock Sensitivity Report

## Scope and method

This is a bounded sensitivity experiment for the classical 144-node phase-coupling simulator. Each of the 144 logical nodes belongs to one of two 72-node domains. Intra-domain edges are fully connected; `bridgeCount` controls the number of deterministic one-to-one cross-domain edges.

A run is counted as converged only when both conditions hold:
- Coherence `R >= 0.98`.
- Maximum circular phase error from the active-node mean phase `<= 0.25 radians`.

A run that does not meet both thresholds within 600 steps is recorded as not converged within the experiment horizon. This is not proof that it could never converge.

## Sensitivity experiment

Executed on Windows x64 with Node.js 24.22.1.

- 10 deterministic seeds: `1, 7, 42, 73, 777, 2026, 369, 144, 2025, 9999`.
- 3 topology/coupling configurations.
- 3 natural-frequency spreads: `0, 0.05, 0.2`.
- 90 total runs, each with a 600-step maximum.

| Coupling | Cross-domain bridges | Frequency spread | Converged |
|---:|---:|---:|---:|
| 2 | 72 | 0.00 | 4 / 10 |
| 2 | 72 | 0.05 | 4 / 10 |
| 2 | 72 | 0.20 | 4 / 10 |
| 4 | 12 | 0.00 | 2 / 10 |
| 4 | 12 | 0.05 | 2 / 10 |
| 4 | 12 | 0.20 | 2 / 10 |
| 4 | 72 | 0.00 | 6 / 10 |
| 4 | 72 | 0.05 | 6 / 10 |
| 4 | 72 | 0.20 | 6 / 10 |

**Overall: 36 / 90 runs (40%) met both thresholds within 600 steps.**

The best tested configuration was coupling 4 with 72 bridges: 18 / 30 runs (60%) converged. Coupling 4 with 12 bridges converged in 6 / 30 (20%); coupling 2 with 72 bridges converged in 12 / 30 (40%). Even the best tested configuration failed in 40% of runs. This indicates substantial sensitivity to initial conditions and the tested parameter range; it does not support a claim of robust synchronization.

## Dropout and rejoin experiment

A second experiment used 6 seeds (`1, 7, 42, 144, 369, 777`) and removed 18, 36, or 72 nodes from the first domain after 20 initial steps. The remaining active network ran for 300 steps; the removed nodes were restored at their last simulated phase. Recovery was then measured for up to 1,800 further steps.

- 18 / 18 runs reached both thresholds within the recovery horizon.
- Recovery took 21–1,132 steps.
- Immediately after rejoining, maximum phase error ranged from approximately 2.44 to 3.14 radians.
- The worst observed recovery time was 1,132 steps (seed 1, 18 nodes removed).

This is a mathematical dropout/rejoin scenario, not a real network partition, service restart, or device reconnection test.

## Reproduction

From the repository root:

```powershell
node .\UnifiedField\QuantumLab\public-interest-resilience\phase-lock-expanded.cjs
node --test .\UnifiedField\QuantumLab\public-interest-resilience\phase-lock-144.test.cjs
```

The experiment writes `phase-lock-expanded-results.json` in the module directory. The result file records each sensitivity run and each recovery run, including seed and measured values.

## Engineering conclusions and limits

1. The 144-role simulator is executable and reproducible, but not yet robust across tested seeds and topologies.
2. More cross-domain bridges improved the pass rate in the tested configurations; this is specific to this dense two-domain graph and should not be generalized to arbitrary networks.
3. Dropout/rejoin recovery succeeded in all 18 tested scenarios, but recovery time varied by more than 50x. A reliability target must specify a maximum acceptable recovery time, not merely eventual convergence.
4. These measurements do not show that 144 live agents, devices, clocks, or physical oscillators are synchronized.
5. The next validation gate is a broader, preregistered parameter sweep, an independent reference implementation, numerical stability checks, and confidence intervals over substantially more seeds.
