# HeavenzFire online swarm admission slice

The bounded runner uses the model ID gemini-3.5-flash-lite, but still requires the authenticated model-list verifier to confirm exact ID equality and generateContent support before inference.

- JSON batches contain 20–25 microtasks; responses must contain one unique id/result pair per submitted task.
- Malformed JSON or schema mismatch fails the whole batch closed and is counted separately.
- Provider timeout is 8–10 seconds.
- RPM, TPM, RPD and concurrency must be positive project-specific values. Unknown or zero values deny launch.
- Free-tier-only is mandatory; paid fallback is denied.
- Receipts and DLQ are append-only SHA-256 hash-chained WALs; checkpoints are atomically replaced after WAL flush.
- Logical tasks, peak in-flight calls, successful inference tasks, fail-closed tasks, DLQ tasks and parse failures are separate counters.
- Shard partitioning rejects more than 256 jobs.

## Integration blocker

Per-process quotas cannot safely enforce one Google project quota across 32–64 independent GitHub runners. The matrix supervisor still needs a shared atomic project-quota lease before 32–64-way online dispatch. Do not substitute per-runner counters for a project-wide quota lock.

The API credential is referenced only by the environment variable name GEMINI_API_KEY. Never log, print, persist or commit its value.
The branch-only GitHub Actions workflow uses a 32-job matrix ceiling (below GitHub 256), read-only GITHUB_TOKEN permissions, and job-scoped OIDC identity. It does not dispatch automatically. It requires the GEMINI_API_KEY secret name, verified free-tier quota variables, and a shared atomic quota-lease endpoint; absent values cause fail-closed admission.
