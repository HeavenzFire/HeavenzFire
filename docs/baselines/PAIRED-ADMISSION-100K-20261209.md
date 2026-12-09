# Paired Admission Benchmark — 100,000 Tasks

**Status:** CI-measured synthetic benchmark; not independently reproduced or corroborated  
**Date:** 2026-12-09  
**Repository:** `HeavenzFire/HeavenzFire`  
**Benchmark commit:** `d92f1e8fbf9eb1192814dff4010d998566015d00`  
**PR:** [#263](https://github.com/HeavenzFire/HeavenzFire/pull/263)  
**Workflow run:** [48378842673](https://github.com/HeavenzFire/HeavenzFire/actions/runs/48378636811)  
**Artifact:** `paired-admission-benchmark-9e24ff0bc3671a5ebd3c42f0daa46737b75ee3dd`  
**Artifact ID:** `16322703688`  
**Artifact SHA-256:** `1aa3be4ab7a18f442ddc03af86f690344f895ff8cccbdfdffb9a85c882584509`

## Environment and method

- Ubuntu 26.04 hosted runner, Node.js v20.20.2, x64, 4 logical CPUs.
- CPU reported by runner: Intel(R) Xeon(R) 6975P-C.
- Deterministic seed: `369963`.
- 100,000 task submissions per regime.
- Two warm-up paired runs, then seven alternating paired repetitions.
- Reported latency is the median; dispersion is p25/p75 and IQR.
- Candidate and baseline decision counts and result checksums must match.
- This is a single-process microbenchmark. It does not include network, worker contention, lane publication, or end-to-end orchestration.

## Results

| Measure | Regime A: dedup baseline | Regime B: eager-topology naive baseline |
|---|---:|---:|
| Input submissions | 100,000 | 100,000 |
| Tasks processed | 80,000 after identical 20% deduplication | 100,000 |
| ALLOW | 4,000 | 100 (0.1%) |
| DENY | 25,333 | 49,900 |
| ABSTAIN | 50,667 | 50,000 |
| Baseline median | 30.011 ms | 60.705 ms |
| Candidate median | 30.158 ms | 11.933 ms |
| Baseline throughput | 3,332,114 tasks/s | 1,647,319 tasks/s |
| Candidate throughput | 3,315,869 tasks/s | 8,380,400 tasks/s |
| Candidate speedup | 0.995x | 5.087x |
| Candidate latency change | 0.49% slower | 80.34% lower |
| Semantic parity | Pass | Pass |

### Regime A — deduplication comparison

Both paths use the same deduplication semantics and process the same 80,000 unique task IDs. The object-task baseline is marginally faster in this run: the shared-lane candidate is 0.49% slower by median, with overlapping quartile ranges. **This regime does not demonstrate an advantage for the candidate.** Direct lane access alone has not shown a measurable win on this workload.

### Regime B — 99.9% non-ALLOW workload

The workload contains exactly 100 ALLOW tasks and 99,900 DENY/ABSTAIN tasks.

- The eager baseline performs topology work for every task and then enforces the policy decision.
- The candidate enforces the ternary policy first and enters topology only for ALLOW tasks.
- Counted topology evaluations: baseline 100,100; candidate 100.
- Candidate median latency: 19.466 ms versus 106.427 ms.
- Observed synthetic speedup: **5.087x**.

This result demonstrates the benefit of **policy-first short-circuiting against an intentionally eager topology baseline**. It does not establish superiority over a conventional implementation that already performs admission before expensive routing. That is a separate and more demanding comparison.

## Safety and correctness observations

- Decision counts and result checksums matched between baseline and candidate in both regimes.
- The exact Regime B mix was asserted by the automated test.
- No denied or abstained task was admitted or routed in the candidate path in this fixture.
- The zero observed violations are limited to these synthetic fixtures and are not a security certification or proof of production safety.

## Limits and next gates

- Energy per successful task: **UNMEASURED**; no calibrated energy meter was available.
- SharedArrayBuffer lane population occurs before the timed region; producer publication and atomic slot ownership are not measured.
- No multi-worker or multi-host contention, durable queue, network, retry, storage, or inference costs are included.
- Only one hosted-runner environment has been measured; repeat on pinned physical hardware and an independent runner.
- Regime A's 0.49% median slowdown should be investigated before claiming the shared-lane representation is generally faster.
- The Regime B 5.467x result must not be generalized beyond the explicitly eager baseline. Next compare against a strong policy-first baseline and measure complete end-to-end cost.
- Energy, memory high-water mark, p95/p99 latency, failure/retry behavior, and multi-worker throughput remain open measurements.

**Decision:** A narrow, reproducible advantage is demonstrated for avoiding eager topology work when 99.9% of tasks are DENY/ABSTAIN. A general system-wide performance or energy advantage is **not yet demonstrated**.
