# Qutrit Advisory Layer — 100,000-Task Benchmark

**Status:** CI-passed synthetic benchmark; not a production result  
**Date:** 2026-12-09  
**PR:** [#265](https://github.com/HeavenzFire/HeavenzFire/pull/265)  
**Workflow:** [48382859680](https://github.com/HeavenzFire/HeavenzFire/actions/runs/48382859680)  
**Artifact:** `qutrit-advisory-benchmark-7cf69d252eac4c9f472ddc2e76ca07b388065744`  
**Artifact SHA-256:** `f2e74573a53e1c8f4eb167e5dcda845001f18d15713648b58210b6881d9b6a51`

## Method

- 100,000 synthetic tasks per mode.
- 1 warm-up and 5 measured repetitions; report median wall time and p25/p75.
- Workload mix: 10% ALLOW, 40% DENY, 50% ABSTAIN.
- Same deterministic classical policy evaluation in every mode.
- Born mode computes normalized qutrit Born probabilities for every task but cannot alter the decision.
- Entropy mode adds the same Born audit and evaluates a real-symmetric 3x3 pure-dephasing density matrix for each classical ALLOW; the configured entropy threshold may downgrade ALLOW to ABSTAIN only.
- Hosted runner: Linux x64, Node v20.20.2, AMD EPYC 9V74, 4 logical CPUs.

## Results

| Mode | Median wall time | Throughput | ALLOW | DENY | ABSTAIN |
|---|---:|---:|---:|---:|---:|
| Classical policy only | 20.309 ms | 4,923,855 tasks/s | 10,000 | 40,000 | 50,000 |
| + Born audit | 60.940 ms | 1,640,959 tasks/s | 10,000 | 40,000 | 50,000 |
| + Born + entropy screen | 97.260 ms | 1,028,169 tasks/s | 0 | 40,000 | 60,000 |

- Born audit is **3.001x total runtime** versus classical-only (+200.1% runtime); decisions remain identical.
- Entropy mode is **4.789x total runtime** versus classical-only (+378.9% runtime).
- The selected synthetic density matrix crossed the configured threshold on all 10,000 ALLOW cases, downgrading all to ABSTAIN. This is a fixture-specific policy outcome, not a statement about real tasks.
- The extra computation is measurable overhead, not a speedup.

## Correctness and safety

- CI syntax checks passed.
- Focused mathematical and safety tests passed, along with the existing ternary policy, autonomy, deterministic queue, and gyroid/braid tests.
- Born probabilities sum to one for valid complex amplitude inputs.
- The tested dephasing map preserves trace and positive semidefiniteness for the tested real-symmetric qutrit states.
- DENY and ABSTAIN are invariant under entropy screening; only ALLOW can be downgraded.
- Born audit does not change classical decisions.

## Engineering decision

**Do not put full Born or entropy calculations on the scheduler hot path.** This benchmark shows substantial CPU overhead and no performance advantage. If retained, use the qutrit layer for sampled/offline audit, diagnostics, or a narrowly justified high-risk review path where the added cost is explicitly budgeted. Keep classical deterministic admission as the authority.

## Limits

- Synthetic single-process benchmark; no production scheduler integration.
- Density matrices are real-symmetric 3x3 only; this is not a full complex Lindblad solver.
- Entropy threshold is an engineering policy mapping, not a theorem that uncertainty means ABSTAIN.
- No calibrated energy measurement, cross-process test, or external baseline.
- No quantum speedup claim.
