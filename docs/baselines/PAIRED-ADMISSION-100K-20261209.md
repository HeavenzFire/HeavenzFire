# Paired Admission Benchmark — 100,000 Tasks

**Status:** REPRODUCED by repository CI on one hosted runner; synthetic only  
**Date:** 2026-12-09  
**Repository:** `HeavenzFire/HeavenzFire`  
**Benchmark commit:** `d71bcedc9367c8c8c080532fac3913b64db910c9`  
**PR:** [#263](https://github.com/HeavenzFire/HeavenzFire/pull/263)  
**Workflow run:** [48378636811](https://github.com/HeavenzFire/HeavenzFire/actions/runs/48378636811)  
**Artifact:** `paired-admission-benchmark-906d2845c250c70876a44d4f4b7928b159b484dd`  
**Artifact ID:** `16320693565`  
**Artifact SHA-256:** `b4c1452f4157b7730eff032c5d79b72d3ded1ada487decf9be740f3b8dc518fc`

## Environment and method

- Ubuntu 26.04 hosted runner, Node.js v20.20.2, x64, 4 logical CPUs.
- CPU reported by runner: AMD EPYC 9V74 80-Core Processor.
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
| Baseline median | 38.736 ms | 106.427 ms |
| Candidate median | 41.105 ms | 19.466 ms |
| Baseline throughput | 2,581,570 tasks/s | 939,610 tasks/s |
| Candidate throughput | 2,432,788 tasks/s | 5,137,250 tasks/s |
| Candidate speedup | 0.942x | 5.467x |
| Candidate latency change | 6.12% slower | 81.71% lower |
| Semantic parity | Pass | Pass |

### Regime A — deduplication comparison

Both paths use the same deduplication semantics and process the same 80,000 unique task IDs. The object-task baseline is faster: the shared-lane candidate is 6.12% slower in this run. **This regime does not demonstrate an advantage for the candidate.** It indicates that direct lane access alone has not earned its overhead on this workload.

### Regime B — 99.9% non-ALLOW workload

The workload contains exactly 100 ALLOW tasks and 99,900 DENY/ABSTAIN tasks.

- The eager baseline performs topology work for every task and then enforces the policy decision.
- The candidate enforces the ternary policy first and enters topology only for ALLOW tasks.
- Counted topology evaluations: baseline 100,100; candidate 100.
- Candidate median latency: 19.466 ms versus 106.427 ms.
- Observed synthetic speedup: **5.467x**.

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
- Regime A's 6.12% regression should be investigated before claiming the shared-lane representation is generally faster.
- The Regime B 5.467x result must not be generalized beyond the explicitly eager baseline. Next compare against a strong policy-first baseline and measure complete end-to-end cost.
- Energy, memory high-water mark, p95/p99 latency, failure/retry behavior, and multi-worker throughput remain open measurements.

**Decision:** A narrow, reproducible advantage is demonstrated for avoiding eager topology work when 99.9% of tasks are DENY/ABSTAIN. A general system-wide performance or energy advantage is **not yet demonstrated**.
