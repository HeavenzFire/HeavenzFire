# HeavenzFire Gyroidal-Toroidal Inference Engine (GTIE)

Status: prototype 0.1.2 — deterministic geometric routing, loopback API, local Ollama inference adapter, bounded inference admission, and a strict hash-chained route audit.

## Components

- `gtie-engine.cjs` — deterministic task embedding, unit-torus distance, Schoen gyroid field, 16-lane logical topology, load-aware routing, and local Ollama adapter.
- `gtie-server.cjs` — loopback-only HTTP API on `127.0.0.1:18798`; exported server factory supports isolated integration tests.
- `gtie-audit.cjs` — JSONL ledger with SHA-256 hash chaining and strict record-schema verification. It stores task hashes and route metadata, not raw prompts. Hash chaining detects record edits but is not a signature or protection against an administrator rewriting the entire ledger.
- `gtie-engine.test.cjs`, `gtie-audit.test.cjs`, `gtie-integration.test.cjs`, `gtie-server.test.cjs` — geometry, topology, routing, adapter, audit, and HTTP contract tests.
- `gtie-benchmark.cjs` — seeded, repeated, randomized paired routing benchmark with per-round median/p95 summaries.
- `gtie-inference-compare.cjs` — matched direct-Ollama versus GTIE inference smoke comparison.
- `reports/` — routing and matched-inference reports plus route audit events.

## Run and validate

From the QuantumLab directory:

```powershell
node --test .\\gtie\\*.test.cjs
node .\\gtie\\gtie-benchmark.cjs
$env:GTIE_OLLAMA_MODEL="qwen2.5:0.5b"
node .\\gtie\\gtie-inference-compare.cjs
node .\\gtie\\gtie-server.cjs
```

Endpoints:
- `GET /health` — service, model, topology, active inference count/limit, and audit integrity.
- `GET /topology` — 16 logical routing nodes and their neighbor references.
- `POST /route` with `{"task":"..."}` — deterministic route and audit receipt.
- `POST /infer` with `{"prompt":"...","model":"qwen2.5:0.5b"}` — local Ollama inference and audit receipt.

## Runtime safeguards

- The HTTP listener binds only to `127.0.0.1`; it is not exposed to the LAN.
- Default request body limit is 64 KiB. Task, prompt, system-message, and model-name fields are validated and bounded.
- Inference admission defaults to one active request. Additional concurrent inference requests receive HTTP 503 with `Retry-After: 2`; no hidden queue accumulates work.
- Server request/header receive timeouts are bounded. SIGINT/SIGTERM initiate graceful server close.
- Environment controls: `GTIE_PORT` (1–65535), `GTIE_MAX_BODY_BYTES` (1 KiB–1 MiB), `GTIE_MAX_INFER_CONCURRENCY` (1–4), and `GTIE_OLLAMA_MODEL`. Benchmark controls: `GTIE_BENCH_TASKS` (100–20,000), `GTIE_BENCH_ROUNDS` (3–30), and `GTIE_BENCH_SEED`.
- The inference adapter uses bounded context, batch, and output settings and unloads the model after each request (`keep_alive: 0`). The comparison script refuses to run below its free-RAM guard.
- The audit verifier rejects malformed JSON, blank records, unexpected fields, invalid sequence/hash links, and malformed lane identifiers.

## Verified evidence on the ASUS host

- Automated suite: 21/21 passing across engine, API, audit, routing benchmark, and controlled A/B evaluation tests; all GTIE `.cjs` files pass `node --check`.
- Hardened live API verification: POST `/route` returned a route and audit receipt; POST `/infer` using `qwen2.5:0.5b` returned the expected `PASS` response in 4.63 s; final health reported the audit chain valid with 5 events and inference admission returned to 0 active / 1 allowed.
- Earlier matched smoke comparison: 3 prompts, same local model and decoding settings; all 3 direct-Ollama and GTIE responses matched exactly. Baseline median wall time 2966.89 ms; GTIE median 2922.80 ms. Three observations are insufficient to establish a speed or quality advantage.
- Randomized paired routing benchmark: 1,000 matched tasks per round × 7 rounds, 200 warm-up tasks, seeded pair-order randomization. Baseline median round duration 7.312 ms (p95 9.339 ms); GTIE median 12.060 ms (p95 14.459 ms); median speedup ratio 0.6063, meaning GTIE was about 1.65× slower on this routing-only workload. Seven rounds are useful evidence but not a formal statistical study.

## Interpretation and limits

The gyroid is a routing geometry, not a new neural-network architecture. Toroidal coordinates do not themselves create quantum computation, energy, phase synchronization, or better reasoning. The 16 lanes are logical routing positions, not 16 independent models or parallel agents. GTIE invokes the same local Ollama model as the baseline.

The prototype remains standalone. It has not been inserted into the existing 16-role orchestrator or gateway. Integration remains gated until a larger randomized paired benchmark and semantic-quality evaluation show a defensible benefit. Existing orchestrator and gateway files are intentionally untouched.

## Routing optimization addendum (2026-12-04)

The earlier 7-round result above is the pre-optimization baseline snapshot. The engine now:
- Precomputes all-pairs graph paths once when the static topology is built.
- Selects the gyroid/load-aware lane and nearest torus anchor in one pass rather than sorting two arrays.
- Computes SHA-256 once per route and reuses the digest for embedding and task hash.
- Avoids a per-lane callback when using the default zero-load lookup.

Validation:
- Optimized route output matched the backed-up implementation across 10,000 generated tasks with varied load maps, including lane, score, distance, load, graph path, and task hash.
- Automated suite remains 21/21 passing, including the controlled A/B harness contracts.
- Randomized paired runs after optimization (1,000 tasks per round, 15 rounds, 200 warm-ups): run A baseline median 7.390 ms vs GTIE 8.132 ms (ratio 0.9088); run B baseline median 11.159 ms vs GTIE 11.030 ms (ratio 1.0117). A separate 7-round check measured 9.702 ms vs 10.715 ms. Results vary substantially; the latest run included a 46.574 ms GTIE p95 round outlier.
- Interpretation: the optimization materially narrowed the original routing gap, but the measurements do not establish a repeatable speed advantage. Treat routing performance as approximately at parity with unresolved host-scheduling noise, not a proven win. No orchestrator integration is authorized by these results.

## Controlled A/B evaluation harness

Run from the gtie directory in PowerShell:

    $env:GTIE_AB_TASKS="5000"
    $env:GTIE_AB_ROUNDS="9"
    $env:GTIE_AB_SEED="20261206"
    node .\gtie-ab-evaluation.cjs
    node --test .\*.test.cjs

The gtie-ab-evaluation.cjs harness compares a conventional nearest-torus-node baseline with GTIE using the same 16-node topology and deterministic task corpus. It runs two distinct scenarios: neutral zero-load routing and GTIE routing with a deterministic synthetic per-lane load profile. Pair order is randomized; individual-call latency and per-round totals are reported separately. CPU is measured in thirty longer, untimed batches per algorithm; process RSS/heap and system free RAM are sampled before and after. Reports contain aggregate metrics, not task text. Both a timestamped report and reports/ab-evaluation-latest.json are written.

### ASUS host run — 2026-12-04

Configuration: Node v24.22.1 on Windows x64, 12 logical CPUs, 16 logical lanes, 5,000 tasks × 9 randomized rounds per scenario (45,000 paired observations per scenario), seed 20261206.

| Metric | Neutral zero-load | Synthetic load-aware |
|---|---:|---:|
| Baseline median round | 33.4187 ms | 34.3311 ms |
| GTIE median round | 35.2585 ms | 34.5028 ms |
| Baseline / GTIE ratio | 0.9478 | 0.9950 |
| Baseline CPU per call | 0.006353 ms | 0.006147 ms |
| GTIE CPU per call | 0.006767 ms | 0.007293 ms |
| Lane agreement | 98.66% | 52.44% |
| Mean torus-distance regret | 0.00010444 | 0.03535719 |

The neutral scenario shows GTIE routing about 5.5% slower by median round time, with near-identical route choices (98.66% agreement); its measured process CPU per call is about 6.5% higher. Under the synthetic load profile, GTIE changes 47.56% of lane choices and incurs a mean torus-distance increase of 0.03536 while applying its load penalty. Median wall time is approximately at parity (GTIE about 0.5% slower), while measured process CPU per call is about 18.6% higher. These are routing-only results. The synthetic loads are not measurements of actual device or service load. CPU figures are process-level batch estimates; memory deltas are process-wide snapshots and not isolated per-algorithm allocations. The report measured process RSS growth of 21.68 MB and heap growth of 8.61 MB over the complete run; these are whole-process deltas, not isolated GTIE allocations. The single host run does not establish a statistically robust speed advantage or that synthetic load-aware choices improve real workload outcomes.

**Decision:** Keep GTIE standalone. The harness now quantifies the routing tradeoff; it does not justify orchestrator integration. A next evaluation should feed measured queue depth/latency into the load provider and test whether that signal improves a defined service-level objective under controlled concurrent workloads.

## Live service telemetry collector

The read-only collector samples the existing loopback health endpoints without restarting or modifying either service:

    node .\\gtie-telemetry.cjs

It writes a timestamped JSON record under `reports/telemetry-<UTC timestamp>.json`. The record includes probe status/latency, orchestrator active runs and configured concurrency, and GTIE active inferences and configured inference concurrency. Failed probes are represented as unavailable (`null` utilization), never as zero load. Snapshot freshness can be checked with the exported `validateSnapshot` helper.

### Live ASUS observation — 2026-12-04T05:19:32Z

- Orchestrator health: reachable; activeRuns=0; maxParallel=1; observed concurrency utilization=0%.
- GTIE health: reachable; active inference=0; inference limit=1; observed inference utilization=0%.
- GTIE audit chain: valid at the health probe.
- Collector output: `reports/telemetry-2026-12-04T05-19-32-144Z.json`.
- Full GTIE test suite: 25/25 passing, including four telemetry tests.

**Telemetry limitation:** These are aggregate service occupancy signals, not queue depth, queue wait, or per-lane load. The orchestrator health endpoint does not expose queue depth; GTIE health exposes only aggregate in-flight inference count. Therefore the collector deliberately does not create a per-lane load provider or change GTIE routing. Aggregate occupancy cannot establish which lane is busy. The next valid instrumentation increment is a separately reviewed, read-only per-lane/queue metrics contract at the component that actually owns dispatch and queue state. Until that exists, retain baseline routing and keep GTIE standalone.

### Follow-up live telemetry confirmation — 2026-12-04T05:34:31Z

A second live collection confirmed both loopback services healthy (HTTP 200):
- Orchestrator health probe: 55.183 ms; active runs 0 / concurrency limit 1.
- GTIE health probe: 17.276 ms; active inferences 0 / limit 1; audit chain valid with 6 records.
- Snapshot: `reports/telemetry-2026-12-04T05-34-31-957Z.json`.

Dispatch-path inspection confirms the orchestrator has a single active execution slot and rejects another approved execution with HTTP 429 while busy; it does not expose a waiting queue. GTIE similarly rejects concurrent inference with HTTP 503 rather than accumulating a queue. Neither service exposes per-lane queue depth or queue-wait time.

**Stage result:** The live aggregate telemetry adapter is implemented and verified. The required lane-specific load signal does not exist in the current service contracts. Do not translate service-wide occupancy into per-lane penalties. The next implementation prerequisite is an explicitly instrumented dispatcher contract that emits lane/worker identity, queued count, active count, enqueue timestamp, and dispatch timestamp; any such instrumentation must be reviewed and tested at the component that owns dispatch state before GTIE consumes it.

## Orchestrator dispatch telemetry integration � 2026-12-04

A telemetry-only patch was applied to the Windows LocalOrchestrator and deployed through its existing DPAPI-backed launcher after the candidate passed tests and the live service was confirmed idle. The orchestrator health endpoint now exposes schema-versioned dispatch counters and role state transitions. A concurrent approved task is still rejected with HTTP 429; no waiting queue or scheduling policy was added. The GTIE collector now preserves the role-level telemetry and reports it as aggregate orchestrator dispatch context.

Live collector artifact: `reports/telemetry-2026-12-04T05-40-55-739Z.json`. At observation time both orchestrator and GTIE were healthy, with zero active runs/inferences. Dispatch telemetry was available; lane-specific load, queue depth, and queue-wait remain unavailable. Role IDs are not assumed to map to GTIE lanes. No routing penalty or orchestrator-to-GTIE load provider is enabled.

Validation after deployment: GTIE suite 25/25 passing; LocalOrchestrator suite 37/37 passing; syntax checks for all four modified `.cjs` files passed. The production orchestrator was restarted and reverified healthy on loopback port 18797 with bearer authentication and DPAPI HMAC approval verification enabled. Backup files with the `telemetry-20261203-233728.bak` suffix are retained beside the modified LocalOrchestrator source and test files.

**Decision:** Dispatch observability is now available end to end. GTIE remains standalone until an explicit, validated mapping from orchestrator roles/workers to GTIE lanes exists and a controlled workload benchmark demonstrates improved service-level outcomes.


### Dispatch adapter contract (v1)

- Added `gtie-dispatch-adapter.cjs` to consume existing 16-role progress events without changing the orchestrator.
- Pairs `role_started` with terminal role events by `runId + roleId`; calculates elapsed wall time from event timestamps.
- Keeps model-reported `durationMs` in a separate field; it is not substituted for wall-clock elapsed time.
- Blocked roles without a start event are recorded with null start and elapsed values.
- Rejects duplicate starts, invalid identity/timestamps, and terminal events earlier than their start.
- Explicitly records `workerId: null` and `laneId: null`. No lane-specific load signal is produced.
- This is a tested adapter library, not yet connected to the live orchestrator event stream. A future integration must add an explicit event sink and retain the raw source events.


### Live 16-role dispatch capture experiment — 2026-12-04

Executed one real local DAG workload through the existing loopback inference gateway using `heavenzfire-qwen-0.5b`, `maxParallel=1`, `maxTokens=128`, and disabled request timeout. The experiment did not modify the live orchestrator scheduler or GTIE routing.

- Run ID: `3990bdc0-b744-4d42-8776-034697fb1ceb`.
- Elapsed run time: 156.135 seconds.
- Role outcome: 10 completed, 2 review_required, 4 blocked, 0 failed.
- The two review-required roles were `researcher` and `test-engineer`; their dependent roles were correctly blocked.
- `reliability-engineer` and `documentation` reached structural completion using deterministic policy fallbacks after model output failed their role contracts. Their completion is not independent model-quality evidence.
- Checkpoint journal integrity: valid; 28 events; all 16 role IDs accounted for.
- Raw progress capture: 42 JSONL events, SHA-256 `6bf5b63fd53a9a7b7da471c3a3740a87d3fa21de66579093ed41ec3d78ca8c90`.
- Adapter replay after correction: 16 terminal role records, 0 pending starts, 0 rejected events, 0 status mismatches.
- The first replay exposed an adapter defect: run-level lifecycle events without role IDs were counted as malformed. The adapter now ignores untracked run/repair events before validating role-only fields; regression coverage added.
- Full GTIE suite after correction: 30/30 passing; adapter and replay syntax checks passed.
- Elapsed role time is computed from actual event timestamps and includes any repair attempt; model-reported duration is preserved separately. Blocked roles have no fabricated start time.
- Worker identity and GTIE lane identity remain null. No per-lane load is inferred.

Artifacts under `reports/dispatch-experiments/`:
- `dispatch-2026-12-04T05-54-49-468Z-a3ebeb.events.jsonl` — raw append-only progress events.
- `dispatch-2026-12-04T05-54-49-468Z-a3ebeb.json` — original run and reconciliation report (retains the first adapter replay's two lifecycle-event rejects).
- `dispatch-2026-12-04T05-54-49-468Z-a3ebeb.replay.json` — corrected adapter replay with zero rejects.

**Experiment decision:** The event capture and adapter reconciliation mechanism is now demonstrated against one real workload. The 16-role quality gate remains HOLD, and this single run does not establish performance improvement, semantic correctness, stable worker identity, or a role-to-GTIE-lane mapping. Keep GTIE standalone; gather repeated workloads and independent semantic review before any routing integration.
