# HeavenzFire Fleet Control Plane

Status: architecture and database foundation; not deployed.

This package defines a production-oriented coordination boundary for a 500-worker HeavenzFire fleet. It is independent of OpenAI Dots. Each HeavenzFire worker has a stable identity, a renewable lease, a monotonically increasing fencing token, and auditable task evidence.

## Target topology
- Control plane: stateless authenticated API; validates every task transition.
- Coordination store: managed PostgreSQL with TLS, backups, point-in-time recovery, and pooling.
- Workers: disposable containers or VMs in independently scalable pools. Workers pull allowlisted tasks; task payloads never contain arbitrary shell commands.
- Evidence: append-only task/lease events and content hashes. Large artifacts belong in object storage, not Git.
- GitHub: source, tests, reviewed migrations, and sanitized evidence summaries only.
- Observability: live heartbeats, valid leases, queue age, latency, retries, verification rate, and cost per verified task.

## Truthful worker accounting
- registered: identity exists.
- connected: authenticated heartbeat inside the freshness window.
- leased: worker owns an unexpired task lease.
- executing: current lease plus recorded start event and fresh heartbeat.
- completed: current fenced attempt submitted successfully.
- verified: independent verifier accepted the result.
- rejected/expired: verification failed or lease expired.

A desired replica count, queued job, workflow matrix entry, or worker registration is not a running worker. Report observed counts with a timestamp and freshness window.

## Scale gates
1. 1 worker: lease, heartbeat, expiry correctness.
2. 10 workers: concurrency, retries, idempotency, crash recovery.
3. 50 workers: sustained load and queue fairness.
4. 144 workers: multi-pool execution and independent verification.
5. 500 workers: controlled cohorts; publish measured concurrency, not target capacity.
6. Production: soak test, failure injection, security review, restore drill, and independent benchmark.

## Database foundation
schema.sql defines the PostgreSQL coordination model and atomic claim function. Requires PostgreSQL 15+ and pgcrypto. Apply with a migration identity; runtime worker credentials must not have DDL privileges.

Still required before live fleet operation:
- authenticated API, hashed per-worker credentials, rotation and revocation;
- task-kind allowlist and strict JSON schema validation;
- heartbeat and fenced completion endpoints;
- independent verifier service and policy;
- quotas, tenant isolation, operator pause/revoke controls;
- managed database, secret manager, container runtime, autoscaling, alerting;
- integration, concurrency, adversarial, and recovery tests.

## Safety boundaries
- No arbitrary command, shell, code execution, or unrestricted network request in task payloads.
- Workers receive only task-scoped inputs and short-lived credentials.
- Every reassignment increments a fencing token; stale workers cannot overwrite newer attempts.
- A worker's own result is never its independent verification.
- Missing or contradictory evidence becomes ABSTAIN, never PASS.
- No credentials, private data, binaries, or raw artifacts in this repository.
- All changes stay on hardbake/local-orchestrator-dots; no automatic merge to main.

## Current truth
This commit creates the coordination schema and protocol specification. It does not provision cloud infrastructure, start workers, or claim live concurrency. See PROTOCOL.md and schema.sql.
