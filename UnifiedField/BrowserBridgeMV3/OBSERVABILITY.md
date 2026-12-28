# Counts contract

| Metric | Definition | Interpretation |
|---|---|---|
| online registered / active / idle / failed | Remote worker IDs in the in-memory registry and their lease/task state | Reference coordinator state; not a count of independent agents or proof of remote liveness |
| shard count / non-empty shards | Logical SHA-256 worker-ID partitions | Fixed at 64; partitions are not independently deployed nodes |
| role counts | Deterministic role assignment for registered IDs | Distribution across the existing 16 role definitions; role labels do not imply separate minds |
| tasks admitted / abstained / denied | Ternary gate result for submitted defensive tasks | Unknown or denied work is not scheduled |
| role tasks pending / acknowledged | Per-role work items and accepted hash receipts | Acknowledgement requires a worker claim and an artifact SHA-256 reference |
| cross-checks | Review records from the designated distinct review roles | A grade is a deterministic tally of reviewer-submitted assertions, not semantic proof |
| local registered / active | Local worker count and active slots | Hard caps: 8 registered / 4 active |
| local rejected-by-cap | Denied local registration attempts | Cumulative counter |
| tabs read / navigated / denied | Browser-local visible text operations | Stored in extension storage; no telemetry egress |
| test counts | Passed / failed / skipped / not-run | Report only observed test-run output |

`GET /v1/metrics` exposes registry, role, task and review counters. An artifact hash is a content reference, not the artifact body; acknowledgement and review summaries are hashed before they are journaled. The hash-chained JSONL evidence ledger records admissions, claims, acknowledgements, reviews and grades; the coordinator fails task admission if its writable evidence path is not configured.

Do not show fabricated zeros or call a harness population live remote workers. The 10k number is a registry capacity target. The scale-soak harness exercises the in-memory reference registry and reports synthetic IDs; it does not provision remote processes or prove independently operating workers.
