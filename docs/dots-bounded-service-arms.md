# Dots bounded service arms

Six bounded GitHub Actions arms run as ephemeral jobs, not persistent AI agents.

- uptime-fleet: Node syntax check and Uptime100 fleet regression suite.
- proof-site: Pages boundary tests and presence checks for the three staged proof-site files; no deploy.
- validation-shards: deterministic orchestrator, semantic-review, fleet-planner, and Tasker adapter suites; no inference or queue dispatch.
- quality-gate: preserves the observed 16-role failure as ABSTAIN; no remote inference and no relaxed acceptance criteria.
- pbpk-diagnostic: records the failed run metadata; cause remains UNKNOWN because the jobs endpoint returned zero jobs and logs were unavailable.
- ledger-selftest: SHA-256 chaining and tamper-detection test. The aggregator emits JSON and JSONL evidence.

Each arm has an 8-minute timeout, workflow concurrency cap of three, contents:read, no secrets, and 14-day artifacts. Consolidated ledger artifact retention is 30 days.

Push on feat/** and ci/** runs on this branch. workflow_dispatch and schedule are declared but GitHub activates them only from the default branch after merge. No merge is performed here.

PASS means the named deterministic check succeeded. ABSTAIN preserves an unresolved gate. FAIL means an observed check failed. A valid ledger does not imply every arm passed.
