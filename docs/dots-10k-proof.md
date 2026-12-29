# Dots 10,000 logical proof and inference ledger audit

## Scope

This is a measured **single-process, single-logical-worker Dots Core proof**. It creates, signs approval for, leases, and completes 10,000 logical tasks through the existing `createDotsCore` implementation using a temporary local journal. It does not create 10,000 operating-system processes, live agents, provider sessions, or external inference calls. Each task lifecycle is executed serially in one process.

## Measurements

The runner records elapsed wall time, completed count, errors, throughput, per-task lifecycle latency p50/p95/p99, temporary journal bytes, and process heap/RSS deltas. Latencies and throughput are measured values and vary by runner. The deterministic state digest excludes timestamps, randomized Ed25519 signatures, timing, and memory measurements so repeated runs can prove deterministic task identity/completion output while reporting independent performance measurements.

The GitHub Actions artifact `dots-10k-proof` contains the exact-head JSON report. A successful test does not substitute for a completed workflow artifact.

## Inference ledger audit

The audit reads the existing Dots inference-ledger JSONL format, verifies canonical serialization, exact field set, monotonic sequence, previous-hash continuity, and each SHA-256 record hash. It reports counts grouped by `model` (the ledger's brain/provider identifier).

The current Dots ledger schema stores prompt/response hashes and byte lengths but no token counts. Therefore every audited record is explicitly flagged `UNKNOWN_NOT_RECORDED`; no token totals or cost equivalents are inferred. The CI proof uses a small synthetic ledger fixture to exercise the chained Dots audit. Pass `--ledger PATH` to audit a supplied Dots ledger file instead. The report also audits the tracked `UnifiedField/SpiritRuntime/inference-ledger.jsonl`: it counts records by brain and flags unknown token values. That legacy file has no previous-hash chain fields, so its chain status is reported as `NOT_PRESENT_IN_LEGACY_SCHEMA`, not as valid or invalid.

## Run

```sh
node UnifiedField/Dots/dots-10k-proof.cjs --out dots-10k-proof.json
node --test UnifiedField/Dots/dots-10k-proof.test.cjs UnifiedField/Dots/dots-inference-ledger.test.cjs
```

The CLI creates and removes a temporary Dots Core journal and synthetic inference ledger. It does not modify a repository ledger or persist application telemetry.
