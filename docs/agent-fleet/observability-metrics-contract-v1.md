# Worker-fleet observability contract v1

Status: design contract; not a claim that every metric below is currently implemented.

## Operating constraints

- Operational observability is local/self-hosted by default. No product analytics, third-party telemetry, tracking identifiers, or automatic external export.
- Metrics describe coordinator observations, not independent proof that a remote process is alive. A heartbeat is a timestamped assertion from a registered worker.
- Never emit lease capability tokens, bearer credentials, secret values, task bodies, user content, or raw environment values in logs or metrics.
- Use bounded labels only: operation, outcome, backend class, and role from an allowlisted vocabulary. Never label by worker ID, task ID, IP address, path, goal, exception message, or arbitrary metadata.
- Missing measurements are unknown, not zero. Synthetic benchmark workers must be explicitly labeled synthetic.

## Metric contract

| Name | Type | Meaning |
|---|---|---|
| `hf_worker_registry_workers` | gauge | Current registered workers by bounded state: active, idle, offline |
| `hf_worker_registry_tasks` | gauge | Current tasks by state: queued, leased, completed, failed |
| `hf_worker_registry_events_total` | counter | Valid journal events by allowlisted event type |
| `hf_worker_registry_operations_total` | counter | Registry operations by operation and outcome |
| `hf_worker_registry_operation_duration_seconds` | histogram | End-to-end registry operation latency; keep replay/lock/append/fsync sub-phases separate when instrumented |
| `hf_worker_registry_lock_wait_seconds` | histogram | Time waiting for the filesystem lock |
| `hf_worker_registry_journal_bytes` | gauge | Current append-only journal size |
| `hf_worker_registry_journal_verify_total` | counter | Journal verification outcomes: valid, invalid, error |
| `hf_worker_registry_lease_expirations_total` | counter | Expired leases, separated by retryable/exhausted outcome |
| `hf_worker_registry_task_attempts_total` | counter | Attempts by terminal outcome, not by task identifier |

All counters are monotonic within one process lifetime; gauges are point-in-time observations. Histograms must publish bucket boundaries and sample counts. Do not aggregate incompatible hosts or runtimes without retaining environment metadata.

## Health semantics

- **Liveness:** process event loop responds; it does not imply dependencies are usable.
- **Readiness:** required local journal path is writable and journal verification succeeds; a missing journal configuration is not ready.
- **Worker online:** last heartbeat is within the configured stale window. It is not proof of task execution or independent worker health.
- **Task success:** lease owner completed the task and supplied a valid output SHA-256; hash presence is not semantic validation.
- **Journal integrity:** every complete line validates schema, sequence, previous hash, and event hash. A valid chain detects modification but does not prove an external trusted origin.

## Logging contract

Emit structured JSON records with timestamp, schema version, severity, component, operation, bounded outcome code, duration, and a correlation reference only when that reference is already non-sensitive and locally generated. Keep human-readable error codes stable. Redact before serialization; never serialize request bodies or arbitrary error objects. Log stack traces only to an access-controlled local diagnostic sink and only after scrubbing paths and values.

## Dashboard and alerting rules

- Show source, branch/commit, observation timestamp, time window, and whether a value is live, cached, replayed, or synthetic.
- Show scrape/collection failure separately from a measured zero.
- Alert on journal verification failure, sustained lock timeout, readiness failure, exhausted lease retries, and repeated worker heartbeat expiry.
- Derive thresholds from measured baseline distributions and documented service objectives; do not invent universal latency or availability targets.
- Do not page on one missed heartbeat without a documented grace window and recovery policy.

## Current implementation gaps to close

1. The lease registry `snapshot()` currently runs lease expiry and may append journal events. A read-only metrics/snapshot path should project observed state without mutating the journal; expiry/reconciliation should remain an explicit state-changing operation.
2. The existing scale benchmark reports combined end-to-end timings. Add phase timings for journal replay/projection, lock wait, append+fsync, selection, and completion before making bottleneck claims.
3. The existing benchmark's synthetic worker IDs must remain clearly marked synthetic and must never be presented as live remote capacity.
4. The current lease registry snapshot exposes counts and event-chain position, but does not yet expose a complete bounded-cardinality metrics contract or operation latency histograms.

## Verification required before production claims

- Unit tests prove that metrics reads do not append events or change journal bytes.
- Tests cover malformed journal, missing/unwritable journal, lock timeout, clock skew, stale worker, expired lease, retry exhaustion, and concurrent readers/writers.
- A benchmark records Node version, OS, architecture, filesystem context, workload sizes, warm-up, trial count, median, p95, and raw samples.
- Independent CI must test the exact branch HEAD. A cancelled, queued, skipped, or missing check is not a pass.

## Task-body isolation and trace lineage

- New task journal events contain a task identifier, SHA-256 digest, opaque payload reference, bounded scheduling metadata, and trace metadata; they do not contain the task body.
- Task bodies are written to a separate per-registry payload directory using an opaque SHA-256-derived filename, exclusive creation, file mode `0600`, and directory mode `0700` where the host filesystem supports POSIX modes. This is access-control separation, not encryption at rest. Windows ACL behavior must be independently validated on supported Windows versions before making equivalent confidentiality claims.
- Snapshot and enqueue responses are metadata-only. The task body is resolved and hash-checked before a lease is appended, then returned only in the authenticated worker claim response.
- Registry snapshots are observational: they project the journal without reconciling or appending expired-lease events. Expired leases are surfaced as metadata; state-changing worker operations perform explicit expiry reconciliation.
- A missing, malformed, unsafe, or digest-mismatched payload fails closed before a lease event is appended. Payload cleanup/retention and orphan reconciliation remain operator-controlled.
- The orchestrator task ledger now writes new task snapshots to an opaque per-snapshot payload file and keeps only task ID, payload digest/reference, bounded state metadata, sequence, and hash-chain fields in the JSONL journal. Payload files use exclusive creation and mode `0600`, with a separate directory using mode `0700` where supported. This is access-control separation, not encryption at rest; Windows ACL behavior still requires independent validation.
- Legacy v1 task-ledger records remain inline and may contain historical task bodies. Migration and retention of those legacy records remain required before claiming historical data minimization.
- Task-ledger v2 events verify sequence, previous hash, event identity, and event hash. The chain detects modifications but does not authenticate the writer or provide non-repudiation; signed provenance and trust-root lifecycle remain open.
- An incomplete final task-ledger record now fails closed without truncation. Recovery must preserve the original bytes and create a separately reviewed repaired derivative.

- Legacy journal entries containing a `goal` field remain readable for compatibility; they are not retroactively redacted. A migration plan is required before claiming that historical journals contain no task bodies.
- Events now carry `traceId`, optional `correlationId`, and `causationId`. Task lifecycle events inherit the task trace/correlation identifiers; causation points to the immediately preceding journal event.
- Trace and correlation identifiers improve cross-component searchability; they are not identity proof. The SHA-256 event chain detects accidental or unsophisticated edits but does not authenticate the writer. Production provenance still requires a separately designed signing/attestation key lifecycle, verifier trust roots, rotation, revocation, and independent verification.

## Audit journal recovery invariant

- Verification is strictly observational: it never truncates, repairs, or appends to the journal.
- An incomplete final JSONL record is reported as `worker_event_incomplete_tail` with the count of complete records and incomplete byte length; the original bytes remain unchanged.
- All state-changing registry operations fail closed while an incomplete tail exists. Recovery requires a separately reviewed, operator-controlled procedure that preserves the original journal bytes as evidence before any repaired derivative is created.
- A successful hash-chain verification establishes internal consistency of the observed journal, not trusted origin, non-repudiation, or semantic correctness.
