# W4-11 — Permanent Service Workers (Lawful Sovereign Architecture)

Status: architecture + policy reference + contract tests. This increment does not claim a deployed always-on distributed service.

## Non-negotiable perimeter
- Workers execute only on Zach-controlled origins, devices, repositories, and explicitly configured local services.
- Browser extension service-worker fetches are same-origin by default. Connection to the local control plane is a separately configured loopback capability (http://127.0.0.1:8765), not an arbitrary cross-origin escape hatch.
- No injection, seeding, persistence, polling, credential use, or task execution inside third-party infrastructure. No stealth, evasion, unsolicited installation, or privilege escalation.
- GitHub Actions is a Zach-repository execution substrate. It is not a permanent process: hosted runners are ephemeral, schedules are best-effort, and schedules may be delayed. Use it for bounded maintenance/validation jobs, not a 24/7 daemon.
- A connect operation transports a task proposal. It does not transfer trust, identity, capabilities, memory, ledger ownership, approval, or authority.

## Fractal topology
| Scale | Representation | Lifetime / authority |
|---|---|---|
| Quantum | Smallest policy decision / capability check | Pure function; no independent daemon |
| Nano | One task attempt or event handler | Bounded invocation with idempotency key |
| Micro | Worker instance / extension event / local poller tick | Sleep/wake; leased work only |
| Cell | Host runtime: extension, local control plane, or CI job | Owns local state and execution boundary |
| Macro | Federated Zach-owned services and repo automation | Coordination only; no shared implicit trust |

The hierarchy is fractal because each level applies the same envelope, identity, policy, evidence, and lifecycle contracts. It does not mean each scale must run a duplicate full agent, keep a process awake, or share mutable memory.

## Substrates
1. **Extension service worker (MV3):** event-driven, browser-managed, restartable. Persist minimal durable metadata in extension-owned storage. Do not rely on globals surviving suspension. Messages are schema-validated and sender-checked. No third-party origin access.
2. **Local control plane:** intended bind 127.0.0.1:8765 only. One authoritative writer per state store. Authenticated local clients, explicit origin/extension ID allowlist, bounded request bodies/timeouts, no redirects, CSRF/origin checks where applicable. Never bind 0.0.0.0.
3. **Local poller:** supervised process or scheduled task on Zach's device. Sleeps when no eligible work exists; bounded polling with jitter/backoff; claims leases atomically; renews only its own lease; stops on kill-switch or expired authorization.
4. **GitHub Actions:** workflow in this repository; schedule and workflow_dispatch; read-only permissions by default; bounded runtime and concurrency. Any future write action requires a separate narrowly scoped approval and permission change.
5. **Owned web origins:** service workers control only the origin on which their registration is scoped. No registration or tasking on third-party sites.

## Connect ≠ trust
Separate four concerns:
- **Transport:** authenticated channel and endpoint allowlist.
- **Identity:** stable worker ID plus operator-owned key/certificate; rotate/revoke independently of transport.
- **Authority:** short-lived, task-scoped capability grant issued by local control plane after human approval.
- **State:** per-substrate ledger namespace and worker-owned lease; never imported merely because a peer connected.

A peer handshake proves only possession of the configured credential and protocol compatibility. It does not approve a task. Every task is data, never executable code. Accept only allowlisted task types and schemas. Agent payloads cannot mint grants, mark themselves approved, change trust tier, or select endpoints.

### Minimal task envelope
heavenzfire.worker-task.v1 contains taskId, idempotencyKey, taskType, schemaVersion, issuerWorkerId, targetWorkerId, issuedAt, expiresAt, capabilityGrantId, approvalRef, typed-data payload, evidenceRefs, and integrity digest.
Reject expired tasks, wrong target, unknown schema, missing approval for consequential work, reused nonce, oversized payload, unknown capability, or invalid integrity digest. Transport retry is at-least-once; side effects must be idempotent. Do not claim exactly-once execution.

## Lifecycle, update, rollback, kill switch
State machine: STOPPED → READY → SLEEPING ↔ POLLING → LEASED → RUNNING → COMPLETED | REVIEW_REQUIRED | FAILED; any active state can transition to DRAINING → STOPPED. Revoked grant, kill-switch, policy failure, lease expiry, or integrity mismatch forces stop/review.
- **Update:** signed/versioned artifact, pinned digest, staged rollout, health + contract tests, operator approval.
- **Rollback:** retain last-known-good artifact and schema compatibility; restore only after integrity verification. Do not roll back ledger events; append a compensating event.
- **Kill switch:** local operator control first; durable signed stop flag replicated only to Zach-owned substrates. Stop claiming leases, cancel cancellable work, release/expire leases, flush evidence, terminate. Restart requires explicit operator reset.
- **Recovery:** lease expiry permits reclamation; old worker must fail a fencing-token check before committing. A single JSONL writer is not a distributed lock.

## Efficiency and “non-entropic” claims
“Reduce waste” is an engineering objective, not a thermodynamic exception. CPUs still use ordinary binary hardware; this architecture does not eliminate heat or entropy.
**Measurable:** idle CPU %, wakeups/hour, poll requests/hour, bytes transferred, cache hit ratio, task latency, retry rate, joules/task (only with calibrated meter or documented platform telemetry), energy per completed task.
**Metaphorical only:** “non-entropic”, “fractal coherence”, “zero waste”, “quantum-to-macro” as poetic descriptions. Do not publish as measured physical properties.
Use event-driven wakeups, bounded exponential backoff with jitter, content-addressed caching, deduplication, batching, sleep on empty queue, and per-worker concurrency/energy budgets. Cache only authorized data; expire entries with their grant.

## Security controls
- Default deny; allowlist exact origins, endpoints, worker IDs, task types, capabilities.
- Loopback binding only; reject Host/Origin mismatch; no redirects; bounded payloads and timeouts.
- Separate secrets from task payloads and logs. Never log bearer tokens, private keys, or raw sensitive payloads.
- Worker identity and grant revocation; nonce replay prevention; lease fencing; idempotency.
- Append-only evidence events with actor, timestamp, policy decision, artifact digest, task ID, outcome.
- Human approval required for external side effects, destructive operations, permission changes, publication, or cross-device execution.
- Fail closed on malformed policy, unavailable verifier, unknown origin, expired grant, and kill-switch state.
- No third-party infrastructure access or persistence, including testing or seeding.

## Existing Unified Field integration boundary
The repository documents proposal inboxes, local worker handshake, remote proposal transport, and opt-in durable ledger primitives. Those are not automatically the canonical distributed service. Adaptive Field Runtime documents a single-process/single-writer model and at-least-once execution. Keep adapters explicit; do not point multiple processes at one JSONL ledger or imply distributed locking. Relevant records: UnifiedField/UNIFIED-FIELD-ARCHITECTURE.md, UnifiedField/AdaptiveFieldRuntime/README.md, UNIFIED_FIELD_STATUS.md.

## Local endpoint contract
Requested endpoint reserved as http://127.0.0.1:8765. This architecture increment does not start or bind that listener. Before deployment, implement and test:
- GET /healthz (no secrets; lifecycle and policy version)
- POST /v1/connect (authenticated handshake only; no task trust)
- POST /v1/tasks/claim (approved scoped lease; fencing token)
- POST /v1/tasks/:id/heartbeat and /complete (owner + lease token)
- POST /v1/control/stop (local operator authorization; durable stop)
- GET /v1/evidence/:taskId (redacted evidence)
No endpoint may execute shell commands or accept code from task payloads.

## Verification
From repository root:
~~~sh
node --test workers/permanent/test/*.test.mjs
node workers/permanent/validate.mjs
~~~
Tests prove local policy behavior only. They do not prove a deployed extension, live local listener, remote device, GitHub schedule, or production energy savings. Muse verification and Zach approval remain separate gates. This branch is not merged to main.
