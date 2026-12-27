# Fleet lease and verification protocol

## Worker identity
Each worker has an immutable worker_id, pool, capability set, and credential whose verifier is stored outside the repository. Identity is not proof of liveness. Authenticated heartbeats include a monotonically increasing sequence, process boot ID, build digest, and protocol version.

## Task lifecycle
queued -> leased -> running -> submitted -> verified

Terminal alternatives: rejected, abstained, cancelled. Expired leases return eligible tasks to queued or dead_letter after the retry budget. Every transition is an append-only event.

## Atomic claim
1. Begin a database transaction.
2. Select an eligible queued task with FOR UPDATE SKIP LOCKED.
3. Increment fence and attempt.
4. Assign worker ID, random lease UUID, and expiry.
5. Append lease-issued event in the same transaction.
6. Commit and return only the allowlisted payload.

Concurrent claims cannot receive the same live lease. Lease UUID is a capability; never log it in plaintext or expose it in dashboards.

## Heartbeat and fencing
Heartbeat succeeds only when task ID, worker ID, lease UUID, and fence match the current row and the lease has not expired. Extend by a bounded duration. A stale attempt receives a conflict and must stop.

Every completion includes the same fencing tuple. The database rejects stale completions even if an old worker resumes after a network partition. Database time is authoritative for lease validity.

## Evidence and verification
A submission includes canonical input SHA-256, task kind/schema version, worker build digest, model/provider identifier when inference was used, output SHA-256, bounded structured result, start/end timestamps, and attempt number. Large artifacts are referenced from separately secured object storage.

An independent verifier checks schema and provenance, replays deterministic checks where possible, and records PASS, FAIL, or ABSTAIN. For consensus-critical tasks, require multiple independently leased solutions plus a verifier that did not produce the candidate answer. Agreement is evidence, not proof of truth.

## Truthful metrics
- connected: authenticated heartbeat within heartbeat TTL.
- leased: unexpired current lease.
- running: leased plus recorded start event and fresh heartbeat.
- completed: accepted submission for the current fence.
- verified: independent verifier decision recorded.
- simultaneous_peak: maximum observed running count over a stated interval.

Never infer these counts from desired replicas, queued jobs, CI jobs, or worker records.

## Failure handling
- Worker crash: lease expires; attempt increments on re-claim.
- Duplicate delivery: idempotency key and fenced transition prevent duplicate acceptance.
- Network partition: heartbeat expiry revokes ownership; old fence cannot commit.
- Verifier disagreement: ABSTAIN and bounded escalation.
- Poison task: retry budget, dead-letter reason, operator review.
- Database unavailable: workers stop claiming; they do not invent local ownership.
- Clock skew: database clock decides lease validity; worker timestamps are diagnostic only.

## API security requirements
TLS everywhere; managed secret store; credential rotation/revocation; per-worker authorization and per-pool quotas; strict task-kind allowlist; input/output size limits; schema validation; redaction; retention policy; operator pause/revoke controls; immutable administrative audit events. No secret material in task payloads, logs, GitHub artifacts, or commits.
