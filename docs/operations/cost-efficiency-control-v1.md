# Cost and Efficiency Control v1

**Status:** Engineering control specification; not a claim that provider billing enforcement is implemented.
**Repository:** `HeavenzFire/HeavenzFire`
**Branch:** `fix/hive-orchestrator-ready`
**Owner lane:** Instance 38/48 — cost and efficiency
**Design constraints:** zero telemetry by default, local-first/hybrid execution, no implicit spend, bounded work, append-only evidence.

## 1. Purpose and non-goals

Reduce duplicated inference, idle worker overhead, unnecessary CI work, queue contention, and oversized evidence while preserving authorization, reproducibility, privacy, and independent verification.

This document does not authorize provider calls, GitHub Actions expansion, runner purchases, paid services, or a concurrency increase. A configured worker slot is not a running worker; a completed model response is not verified work.

## 2. Current observed baseline

The inspected branch contains:

- A 16-role dependency DAG. The local orchestrator manifest limits `maxParallel` to 1–4.
- A local `CapacityGovernor` with a configured ceiling of at most 64, default maximum 32, memory reserve, estimated memory per worker, backend slots, and an active-worker counter.
- A bounded independent-work runner capped at 64 lanes.
- A durable worker lease registry whose journal replay, projection, lock acquisition, append+fsync, task selection, and lease lifecycle are included in its end-to-end benchmark.
- A separate deterministic scheduler benchmark that explicitly excludes model inference, network, disk persistence, and cross-host coordination.
- A documented 72-shard GitHub Actions validation matrix. These are validation jobs, not autonomous model workers.
- A documented staged scale path of 16-role correctness, 72-shard measurement, 250 logical slots, and only then a 1,000-slot target.

The local lease registry is single-host filesystem coordination. It is not a shared multi-host coordinator. The current Hive architecture documentation also records a role-registry ownership/documentation drift: the Hive imports roles from the QuantumLab DAG while the 1,000-worker plan names a FieldCore registry that was not present in the inspected tree.

## 3. Admission contract

Every proposed run must be admitted against all of these independent ceilings:

1. **Authorization:** trusted approval for the exact task identity and immutable input digest.
2. **Global concurrency:** configured run ceiling.
3. **Backend concurrency:** provider/backend slots and any known quota ceiling.
4. **Resource headroom:** available memory after reserve; CPU slots for CPU-bound work.
5. **Task budget:** maximum attempts, deadline, maximum prompt/input bytes, and maximum output tokens.
6. **Evidence budget:** bounded artifact count and size, with hashes retained for every accepted artifact.

Unknown capacity is not unlimited capacity. If resource or backend capacity cannot be established, queue or abstain; do not dispatch optimistically. A capacity plan is advisory until its reservation is atomically held by the execution path. Never treat an inspection-only plan as a reservation.

## 4. Cost accounting model

Do not embed provider prices in code or infer them from model names. Prices and billing units change and must be supplied as versioned, operator-approved configuration before any billable path is enabled.

For each task attempt, retain the following non-secret counters when the backend exposes them:

- input tokens and output tokens;
- cache-read and cache-write tokens, if separately reported;
- provider request count;
- wall-clock duration;
- backend/model identifier and configuration digest;
- retry number and retry reason;
- whether the result was reused from a verified local cache;
- estimated cost only when a dated price schedule and matching billing units are available.

A conservative task estimate is:

`estimatedCost = inputTokens × inputRate + outputTokens × outputRate + cacheReadTokens × cacheReadRate + cacheWriteTokens × cacheWriteRate`

The estimate must include currency, rate-card version, effective date, and the source of the rates. If any required rate or usage counter is unknown, report cost as **unknown**, not zero. Never represent an estimate as an invoice or settled charge.

For a run, sum attempt estimates, not only the final successful attempt. Failed and superseded attempts still consume resources.

## 5. Work minimization

Apply optimizations in this order, because each preserves more evidence and reduces less work risk:

1. **Skip unchanged work:** derive task identity from canonical task input, dependency result digests, policy version, and toolchain identity. Reuse only when all inputs match.
2. **Deduplicate in-flight work:** enforce an idempotency key before dispatch. Concurrent identical requests should share one admitted task rather than start duplicate inference.
3. **Reuse verified artifacts:** cache immutable outputs by content digest. Cache hits must retain the original provenance and verification state; a cache hit does not upgrade an unverified result.
4. **Route locally first:** use an already-running, approved local backend when it meets the task's capability and quality requirements. Do not start heavyweight models merely to avoid a small request.
5. **Reduce prompt size:** send only the minimum required context, cite source digests, and avoid repeatedly embedding repository-wide context.
6. **Bound output:** use role-specific output ceilings and structured deliverables. Reject or truncate only under an explicit documented policy; preserve a digest and status for rejected oversized output.
7. **Batch independent work:** use bounded batches only where independence is proven. Keep dependency DAG scheduling separate from generic fan-out.
8. **Stop waste:** propagate cancellation, enforce deadlines, and do not retry non-retryable failures.

## 6. Retry and backpressure policy

- Retry only classified transient failures.
- Use bounded exponential backoff with deterministic jitter derived from task identity and attempt number; never use deterministic scheduler randomness for secrets, lease capabilities, or cryptographic tokens.
- Enforce both maximum attempts and an overall task deadline.
- Do not retry authorization failures, invalid inputs, policy denials, evidence-integrity failures, or unknown failure classes automatically.
- Respect backend rate-limit responses and retry-after hints when available.
- Keep failed attempt evidence; do not overwrite a previous attempt's output.
- When queue delay or backend saturation rises, reduce admission or queue work rather than increasing concurrency.
- Expired leases are stale, not proof of completion and not permission for blind replay.

## 7. CI and worker-fleet efficiency

- Keep static validation separate from model-worker execution.
- Use path-aware CI only when its dependency map is complete; retain a full validation path for shared contracts, policy, and release candidates.
- Cancel superseded branch CI runs only when the newer run validates the same or a superset of changed inputs.
- Prefer one aggregate job over repeating identical setup in every shard when the artifact and failure-isolation tradeoff is measured.
- Record queue wait, runner start delay, execution time, cache hit rate, artifact bytes, and per-shard outcome.
- Scale logical slots independently from process count. One bounded runner may process multiple logical tasks serially.
- Do not advance from 72 to 250 or 1,000 until the preceding gate has reproducible evidence, quota ceilings, and recovery/fencing tests.

## 8. Required metrics and acceptance gates

| Metric | Definition | Required interpretation |
|---|---|---|
| Duplicate suppression | Duplicate requests prevented / duplicate requests observed | Report numerator and denominator |
| Cache hit rate | Verified cache hits / eligible cache lookups | Separate exact-input hits from partial/context reuse |
| Cost per accepted result | Sum of attempt estimates / independently accepted results | Unknown if rates or usage are incomplete |
| Token efficiency | Accepted useful output tokens / total billed tokens | Define useful output before measurement |
| Queue delay | Dispatch start minus enqueue time | Report p50, p95, max |
| Worker utilization | Busy leased time / observed eligible worker time | Do not count registered slots as live workers |
| Retry amplification | Total attempts / distinct tasks | Segment by retry reason |
| Artifact overhead | Evidence bytes / completed task | Do not remove required provenance to improve this metric |
| CI duplication | Repeated setup/validation work across shards | Only optimize after dependency coverage is demonstrated |

A performance change is accepted only with a same-host, same-runtime, same-input baseline; multiple trials; median and p95; raw result artifacts; and a test proving that correctness, authorization, and evidence retention did not regress. Report absolute values and deltas. Do not publish a percentage improvement without both measurements.

## 9. Privacy and telemetry boundary

Default to local measurement and append-only local evidence. Do not introduce outbound telemetry, analytics, tracking identifiers, or external cost-reporting services. Provider usage data may be retained only as part of the explicitly approved task evidence path and must exclude credentials, raw authorization headers, and unrelated personal data.

## 10. Known implementation gaps

The inspected code provides resource-aware capacity planning and bounded execution, but this review did not establish:

- an atomic cross-process budget reservation covering concurrent runs;
- a universal token/cost ledger across local and remote providers;
- a dated, operator-approved provider rate-card mechanism;
- a shared multi-host lease coordinator with fencing;
- measured end-to-end cost per independently accepted result;
- verified CI cache or path-filter savings for this branch.

These remain **not verified / not implemented by this document**. Do not claim cost enforcement merely because a capacity governor exists.

## 11. Verification plan

Before enabling any paid or remote execution path:

1. Unit-test missing/unknown resource data, zero backend slots, exhausted budget, and concurrent reservation races.
2. Verify that two processes cannot reserve the same remaining budget or exceed a per-run ceiling.
3. Verify retries charge each attempt and cannot reset the task's total budget.
4. Verify cache reuse requires exact immutable input and policy digests.
5. Verify cancellation and timeout release capacity exactly once while preserving attempt evidence.
6. Verify dashboards distinguish measured usage, estimates, unknown values, and configured ceilings.
7. Run benchmarks offline with temporary directories and synthetic inputs; do not invoke providers or spend money.
8. Obtain explicit operator approval for any later billable integration.

**Acceptance status:** specification added; implementation and runtime measurements remain separate gates.
