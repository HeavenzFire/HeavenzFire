# Dots bounded service arms

Six bounded GitHub Actions arms run as ephemeral jobs, not persistent AI agents.

- uptime-fleet: Node syntax check and Uptime100 fleet regression suite.
- proof-site: Pages boundary tests and presence checks for the three staged proof-site files; no deploy.
- validation-shards: deterministic orchestrator, semantic-review, fleet-planner, and Tasker adapter suites; no inference or queue dispatch.
- quality-gate: preserves the observed 16-role failure as ABSTAIN; no remote inference and no relaxed acceptance criteria.
- pbpk-diagnostic: records the failed run metadata; cause remains UNKNOWN because the jobs endpoint returned zero jobs and logs were unavailable.
- ledger-selftest: SHA-256 chaining and tamper-detection test. The aggregator emits JSON and JSONL evidence.

Each arm has an 8-minute timeout, workflow matrix concurrency cap of one, contents:read, no secrets, and 14-day artifacts. Consolidated ledger artifact retention is 30 days.

Push on feat/** and ci/** runs on this branch. workflow_dispatch and schedule are declared but GitHub activates them only from the default branch after merge. No merge is performed here.

PASS means the named deterministic check succeeded. ABSTAIN preserves an unresolved gate. FAIL means an observed check failed. A valid ledger does not imply every arm passed.

## Manual operation and failure interpretation

Run one arm from the repository root:
```sh
node scripts/dots-service-arms.mjs --arm uptime-fleet --out artifacts/uptime-fleet.json
```

After collecting exactly one JSON result for each of the six declared arm IDs:
```sh
node scripts/dots-service-arms.mjs --aggregate artifacts/arms --out artifacts/dots-ledger.json
```

The aggregate rejects missing, duplicate, unknown, malformed, or internally inconsistent arm records. It reports PASS only when every arm passes, ABSTAIN when no arm fails but at least one remains unresolved, and FAIL when any arm fails. FAIL produces a non-zero process exit code; ABSTAIN remains visible and is not relabeled PASS. A successful hash-chain check proves only the integrity of the supplied records, not the truth of their contents or completion of a scheduled run. Inspect each arm's command, exit code, timeout flag, bounded output tail, and test counts to locate a failure. A spawn error or timeout is a failed check, not a pass.

The workflow permits only one active run per ref and does not cancel an active run when a newer run arrives. A newer run may wait pending; GitHub may retain only the latest pending run for a concurrency group. This protects an in-progress evidence collection from being interrupted by a replacement run.
