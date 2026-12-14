# W3-11 — Fractal Hierarchy Infrastructure

Status: architecture and conformance specification; implementation must be proven by code-level tests before production enablement.
Repository: HeavenzFire/HeavenzFire
Branch: feat/w3-11-fractal-hierarchy-infrastructure
Authority: GPT authors/integrates on branch; Muse independently verifies; Zach approves. No merge to main is authorized by this work item.

## 1. Purpose and non-claims

Define one recursive worker fabric whose workers retain the same protocol-level abilities at every scale. Scale changes scope, resource limits, concurrency and delegation depth; it does not remove identity, memory interfaces, messaging, evidence, consensus participation, or lifecycle semantics.

The hierarchy labels are operational partitions, not claims about quantum physics or biological equivalence. “Quantum” means the smallest accountable execution unit in this software design. The cell/molecule/DNA/RNA analogy is an organizational metaphor, not a physical implementation claim.

This specification does not claim that 372 commits, resonance 1.0000, a chained ledger, a 1,000-worker fleet, or any worker population is verified. Those are evidence targets to independently establish. A Git commit count is not proof of behavior; a hash chain is not an authenticated signature; a score of 1.0000 is meaningless without a defined metric, denominator, dataset, and reproducible run.

## 2. Invariants

1. **Capability parity:** every worker conforms to the same versioned Worker Contract. A scale policy may deny an operation, but the worker still exposes the same capability interface and returns a typed denial.
2. **Stable identity:** identity is immutable and globally unique within a fabric namespace. Reincarnation creates a new incarnation ID while retaining a parent lineage link.
3. **Least authority:** capabilities are explicit, scoped, expiring grants. Descendants cannot amplify authority inherited from an ancestor.
4. **Memory is not a shared mutable blob:** memory is a versioned, content-addressed set of records with provenance, scope, ACL, causal metadata, and retention class.
5. **No implicit global replication:** memory sync is policy-driven; secrets and private task payloads do not replicate by default.
6. **At-least-once transport, exactly-once effects:** messages may be redelivered; handlers must be idempotent using message ID + effect key. Exactly-once network delivery is not promised.
7. **Ledger-before-effect:** state transitions that change authority, lineage, memory visibility, task ownership, or lifecycle must append and verify a ledger event before becoming externally visible.
8. **Fencing:** every lease has a monotonically increasing fencing generation. Stale workers cannot commit after lease expiry or reassignment.
9. **Bounded recursion:** depth, fan-out, total descendants, wall time, token/compute budget, memory quota and retry count are hard limits.
10. **Isolation:** failure, compromise, overload, or malformed output at one worker/branch cannot corrupt siblings or parent state.
11. **Human gate:** Zach approval is required for privileged policy changes, irreversible actions, external publication, production rollout, and any merge to main.
12. **No autonomous merge:** this branch is the maximum authorized Git write scope. Do not merge or retarget to main.

## 3. Scale model and addressing

Canonical scale order: quantum < nano < micro < cell < macro. A worker may spawn children at the same or lower scale only if policy permits; upward scale transitions are coordination/aggregation, never identity promotion. A child is a peer-capable worker with a narrower task envelope, not a lesser intelligence class.

Canonical address:
`hf://<fabric>/<tenant>/<mission>/<lineage>/<scale>/<worker-id>@<incarnation>`

- fabric: stable fabric identifier.
- tenant: security and billing boundary.
- mission: bounded mission/workflow.
- lineage: immutable root-to-node path of worker IDs.
- scale: one of quantum, nano, micro, cell, macro.
- worker-id: globally unique opaque ID (UUIDv7 or equivalent).
- incarnation: monotonically increasing generation for that worker ID.

Each worker record includes `workerId`, `incarnation`, `fabricId`, `tenantId`, `missionId`, `parentWorkerId`, `lineagePath`, `scale`, `contractVersion`, `capabilityManifestDigest`, `policyDigest`, `createdAt`, `expiresAt`, `status`, `publicKeyId`, `leaseGeneration`, and `memoryHeads`.

Identity proof is a signature over canonical registration claims, issued by a trusted fabric identity authority. Do not treat a worker-supplied string ID as authentication. Keep private keys outside event payloads and logs. Use key rotation and revocation records.

## 4. Capability parity contract

Every scale implements the same interfaces:
- `identity.describe()`, `identity.prove()`
- `capabilities.list()`, `capabilities.authorize(request)`
- `memory.read(query, scope)`, `memory.propose(record)`, `memory.sync(cursor, policy)`
- `workers.spawn(spec)`, `workers.retire(reason)`, `workers.status()`
- `messaging.send(envelope)`, `messaging.subscribe(topic)`, `messaging.ack(messageId)`
- `ledger.append(event)`, `ledger.verify(range)`
- `consensus.propose(proposal)`, `consensus.vote(proposalId, vote)`
- `tasks.claim()`, `tasks.heartbeat()`, `tasks.complete(evidence)`, `tasks.fail(reason)`
- `health.report()`, `evidence.attest(run)`

The capability manifest is declarative and signed. Example capability dimensions: `memory.read:mission`, `memory.write:private`, `worker.spawn:scale<=micro`, `message.publish:mission.events`, `ledger.append:own-lineage`, `consensus.vote:proposal-class-X`. Capability evaluation returns allow/deny/abstain with reason code, policy digest, grant ID and expiry. Deny by default. No worker may grant itself a capability.

## 5. Spawn, admission and retirement lifecycle

State machine:
`proposed -> admission_pending -> admitted -> initializing -> ready -> active -> draining -> retired`
Exceptional terminal states: `rejected`, `quarantined`, `expired`, `failed`.

Spawn protocol:
1. Parent submits a signed SpawnIntent with purpose, input digest, child scale, required capabilities, budget, deadline, fan-out and recursion depth.
2. Admission checks tenant policy, parent grant, scale bounds, remaining budget, lineage cycle, duplicate idempotency key, rate limits and mission approval.
3. Identity authority issues child ID/incarnation and a narrowly scoped credential.
4. Ledger records WorkerSpawnProposed, WorkerAdmitted, WorkerInitialized and WorkerActivated.
5. Child proves possession of its credential, loads only authorized memory heads, runs conformance self-check, and registers heartbeat.
6. Parent receives child address, contract version, grant digest and evidence reference—not private key material.

Retirement is cooperative first: stop new tasks, finish/cancel bounded in-flight work, checkpoint allowed memory, release leases, revoke grants, append retirement event, then destroy ephemeral secrets. Hard retirement quarantines immediately, revokes credentials and increments fencing generation. Tombstones remain in the ledger; IDs are never reused. Descendant retirement policy is explicit (cascade, reparent, or orphan-to-quarantine), never implicit.

## 6. Memory model and replication

Memory record fields:
`recordId`, `ownerWorkerId`, `scope` (worker/lineage/mission/tenant/public), `kind`, `schemaVersion`, `contentDigest`, `contentRef`, `classification`, `acl`, `sourceEventId`, `causalParents[]`, `vectorClock`, `createdAt`, `expiresAt`, `retentionPolicy`, `signature`.

Rules:
- Replicate metadata and content separately. Content moves only when the recipient is authorized.
- Default replication: worker-private stays local; lineage memory syncs to authorized descendants/ancestors; mission memory syncs to mission members; tenant memory requires tenant policy; public memory requires explicit publication approval.
- Sync is anti-entropy over signed Merkle roots and cursors. Exchange missing record IDs, validate schema/signature/ACL, then fetch permitted content by digest.
- Conflict resolution is deterministic: immutable facts are multi-value with provenance; mutable projections use causal order plus explicit resolver policy; never silently last-write-wins across concurrent branches.
- Revocation/tombstone records propagate before content deletion. A disconnected replica must not resurrect revoked data after reconnect.
- Memory snapshots are immutable and content-addressed. Worker prompts receive selected snapshot digests, not unbounded full memory.
- No secrets, credentials, raw auth tokens, or private keys in replicated memory or ledger payloads.

## 7. Message routing across scales

Envelope fields: `schema`, `messageId`, `idempotencyKey`, `correlationId`, `causationId`, `from`, `to`, `route`, `topic`, `scope`, `priority`, `deadline`, `hopLimit`, `traceContext`, `payloadDigest`, `payloadRef`, `classification`, `requiredCapabilities`, `createdAt`, `signature`.

Routing:
- Downward: macro→cell→micro→nano→quantum via explicit delegation tree and capability matching.
- Upward: child→parent via result/evidence summaries, memory deltas, health and dissent; parent validates digest and provenance.
- Lateral: sibling routing only through authorized mission topics or parent-mediated mailbox; no arbitrary peer discovery.
- Cross-branch: broker verifies tenant, mission, ACL, signature, hop limit and rate budget.
- Every hop appends trace metadata; routing must preserve correlation/causation IDs.
- Dead-letter malformed, expired, unauthorized, over-budget or exhausted-retry messages. Quarantine poison messages; never retry unboundedly.
- Backpressure uses bounded queues, per-tenant fair scheduling, admission control and circuit breakers. Priority cannot bypass security policy.

Delivery semantics: at-least-once. Consumer inbox stores message ID and effect key transactionally with the effect. Duplicate deliveries return the stored outcome. Acknowledgment occurs only after durable handling. Expired messages cannot execute.

## 8. Ledger anchoring — heavenzfire.event.v1

Use the canonical event envelope:
`schema="heavenzfire.event.v1"`, `eventId`, `eventType`, `aggregateId`, `aggregateVersion`, `fabricId`, `tenantId`, `missionId`, `workerId`, `parentWorkerId`, `scale`, `correlationId`, `causationId`, `idempotencyKey`, `occurredAt`, `recordedAt`, `actorKeyId`, `payloadDigest`, `payloadRef`, `previousEventHash`, `eventHash`, `signature`.

Required event types include:
- WorkerSpawnProposed, WorkerAdmitted, WorkerInitialized, WorkerActivated
- WorkerHeartbeat, WorkerCapabilityGranted, WorkerCapabilityRevoked
- MemoryRecordProposed, MemoryRecordCommitted, MemorySyncStarted, MemorySyncCompleted, MemoryTombstoned
- MessageAccepted, MessageRouted, MessageDelivered, MessageRejected, MessageDeadLettered
- ConsensusProposed, ConsensusVoteCast, ConsensusCommitted, ConsensusAborted
- WorkerDraining, WorkerRetired, WorkerQuarantined, WorkerRecovered
- TaskClaimed, TaskCompleted, TaskFailed, LeaseExpired, FencingGenerationAdvanced

Canonicalization: UTF-8 JSON canonicalization with sorted object keys, stable number encoding, no NaN/Infinity, explicit schema version, and normalized timestamps. Hash = SHA-256(canonical event excluding eventHash and signature, including previousEventHash). Signature = Ed25519 over eventHash and domain separator. Verify schema, event hash, signature, sequence/version, predecessor hash, authorization and idempotency before projection. Hash chain proves tamper-evidence relative to a trusted checkpoint; signatures authenticate signing keys; external checkpoint anchoring is needed to detect full-log truncation or fork attacks.

Keep event payloads small and non-sensitive. Large content is content-addressed and access-controlled out-of-band. The ledger is append-only; current worker/task state is a rebuildable projection. The existing single-host JSONL lease registry is a useful local primitive but is not a multi-host distributed consensus store. Do not silently relabel it as one.

## 9. Consensus hooks

Consensus is used for shared state transitions, not every ordinary message. Proposal contains proposal ID, type, canonical body digest, affected aggregates, policy digest, electorate snapshot, quorum rule, deadline, and required human gate.

Phases:
1. PROPOSE: validate proposer authority, schema, evidence and replay protection.
2. DELIBERATE: eligible workers independently evaluate; votes are signed allow/deny/abstain with reason/evidence digests.
3. RESOLVE: apply deterministic quorum against the frozen electorate snapshot. Abstentions count toward participation but not affirmative weight unless policy says otherwise.
4. COMMIT: append ConsensusCommitted and the state transition atomically through the authoritative ledger writer.
5. ABORT: record timeout, insufficient quorum, conflicting decision or policy veto.

Default safety rule: no simple majority may override explicit human approval, capability policy, tenant boundaries, or security veto. For N eligible voting identities, quorum and Byzantine assumptions must be configured per proposal class; never claim Byzantine fault tolerance without specifying fault bound, authenticated independent identities, synchrony assumptions and implementation tests. A worker and all its descendants controlled by the same principal do not count as independent voters. Dissent remains durable and visible.

## 10. Failure isolation and recovery

Isolation domains: worker process, child subtree, cell, mission, tenant and fabric. Apply resource quotas, process/container sandboxing, bounded memory/CPU, network egress policy, secret scoping, queue quotas and independent circuit breakers.

Failure classes: crash, heartbeat timeout, lease expiry, malformed protocol, invalid signature, hash-chain break, memory divergence, budget exhaustion, repeated task failure, policy violation, suspected compromise.

Response:
- transient crash: lease expires, fencing generation advances, task retries within attempt budget;
- malformed/unauthorized input: reject and audit; do not retry;
- hash/signature failure: quarantine source and affected branch; fail closed;
- memory divergence: freeze merge, exchange signed Merkle proofs, reconcile under policy;
- child failure: parent may respawn only after new admission; sibling branches continue;
- parent failure: children enter bounded orphan grace, then reparent only through authorized ledger event or quarantine;
- tenant/fabric failure: isolate tenant/fabric without cross-tenant cascade.

Recovery must be replayable from verified ledger events and immutable snapshots. Never restore stale credentials or old fencing generations.

## 11. Security, privacy and operational limits

- Local-first and no telemetry by default. Any remote transport is opt-in, authenticated, encrypted and documented.
- No credentials or sensitive payloads in Git, workflow logs, test fixtures or public artifacts.
- Signed identity, mTLS for remote channels, per-worker short-lived credentials, key rotation and revocation.
- Enforce recursion depth, fan-out, active descendants, queue bytes, message size, memory quota, event size, lease duration, retries, runtime and cost budgets.
- Redact secrets before logging; audit denied actions without copying secret values.
- Separate control plane, data plane and evidence plane.
- All administrative operations require scoped authorization and append-only audit records.
- Human approval remains mandatory for production enablement and irreversible external effects.

## 12. Implementation boundaries and integration plan

Integrate incrementally with existing HeavenzFire components:
- Reuse the local worker lease registry for single-host lease mechanics; add fencing generation and lineage-aware worker identity without pretending its filesystem lock is distributed.
- Reuse shared task contract and role registry for task schema and dependency metadata.
- Reuse PeerLink only behind the authenticated message envelope and policy broker.
- Add an adapter layer rather than rewriting the current orchestrator.
- Keep the dashboard a read-only projection; do not expose lease tokens, private payloads or service credentials.
- Distributed mode remains disabled until a transactional shared store or rigorously tested consensus backend exists.

Phases:
A. Contract/schema and deterministic reference implementation.
B. Local single-host adapter and migration tests.
C. Memory Merkle sync in a local multi-process test harness.
D. Message broker with idempotent inbox/outbox and routing tests.
E. Consensus adapter with fault-injection and human-approval gate.
F. Remote transport only after threat model, key management, multi-host CAS/fencing and budget gates.
G. Capacity test at 16, 72, 250, then 1,000 logical slots; report actual process/lease counts separately.

## 13. Verification plan and acceptance criteria

Required tests:
- identity uniqueness, reincarnation, signature verification, revocation, spoof rejection;
- contract capability parity across all five scale labels;
- no authority amplification through recursive spawn;
- depth/fan-out/budget exhaustion fails closed;
- spawn idempotency, duplicate intent, race conditions, retirement, orphan recovery;
- memory ACL isolation, Merkle convergence, causal conflict, tombstone propagation, revoked-record non-resurrection;
- upward/downward/lateral routing, hop limit, expiry, duplicate delivery, poison queue, backpressure;
- ledger canonicalization, hash/signature verification, chain corruption, truncation checkpoint detection, replay and projection rebuild;
- consensus quorum boundaries, duplicate voter suppression, correlated identity exclusion, dissent preservation, Zach veto;
- failure injection at worker, subtree, cell and tenant boundaries;
- cross-process concurrency, multi-host claim races, stale fencing token rejection;
- resource exhaustion and denial-of-service bounds.

Acceptance gates:
1. All unit and property tests pass with deterministic seeds.
2. All five scale classes pass the same contract conformance suite.
3. No cross-tenant memory or message access in adversarial tests.
4. No stale lease/fencing generation can commit.
5. Rebuild from ledger produces byte-equivalent canonical projections.
6. Every state-changing effect has a matching verified ledger event.
7. Fault injection demonstrates sibling and tenant isolation.
8. No secret appears in fixtures, logs, artifacts or event payloads.
9. CI report includes commit SHA, workflow run ID, test counts, failures, durations and artifact digests.
10. Muse produces an independent verification report; Zach explicitly approves before any production activation or merge.

## 14. Evidence and proof protocol

Evidence bundle naming:
`artifacts/w3-11/<UTC-date>/<branch>/<commit-sha>/`
- `manifest.json`: commit, branch, base SHA, toolchain, test commands, run IDs, artifact hashes.
- `architecture-review.md`: invariants, threat model, unresolved decisions.
- `contract-conformance.json`: per-scale test results and capability manifest digests.
- `identity-lifecycle.json`: spawn/retire/revoke/reincarnation results.
- `memory-sync.json`: Merkle roots before/after, authorized record counts, convergence and conflict results.
- `routing-chaos.json`: route cases, duplicates, delays, drops, retries and dead-letter counts.
- `ledger-verification.json`: event count, sequence range, checkpoint, chain root, signature failures, replay digest.
- `consensus-faults.json`: electorate, quorum, votes, dissent, veto and commit/abort outcomes.
- `isolation-report.json`: injected faults and blast-radius observations.
- `capacity-report.json`: logical slots, active processes, valid leases, throughput, p50/p95/p99 latency, resource usage and cost.
- `muse-independent-review.md`: reviewer identity, exact commit SHA, commands, findings, disposition.
- `zach-approval.json`: explicit approval scope, reviewed commit SHA, timestamp and decision. Approval is not inferred from a commit or chat mention.

### Claims verification: 372 commits

Verify with GitHub's commit graph on a fixed repository and ref. Record exact command/query, count semantics (reachable commits vs first-parent commits), branch, base SHA, head SHA, time and pagination completeness. Deduplicate by commit SHA. Report repository-wide reachable count and branch-specific count separately. A displayed UI count or hand-entered number is not proof. This count says nothing by itself about quality or completion.

### Claims verification: resonance 1.0000

Do not accept a bare scalar. Define resonance as a named metric with formula, inputs, normalization, denominator, missing-data behavior, thresholds and version. Publish the complete per-pair/per-worker observations and deterministic fixture. Recompute independently from raw records; report sample size, confidence/uncertainty where relevant, and exact run SHA. If resonance means agreement, distinguish agreement from correctness and independence. A shared prompt or duplicated agent output cannot count as independent corroboration. 1.0000 is accepted only if recomputation exactly matches and all input records are authenticated and complete.

### Claims verification: chained ledger

Report event count, schema versions, sequence continuity, predecessor-hash checks, event-hash checks, signature/key verification, duplicate IDs, checkpoint roots and replay result. Test edits, deleted middle events, truncated tails, full-prefix truncation and forked histories. A local SHA-256 chain alone only detects internal discontinuity; a trusted signed/external checkpoint is required to detect rollback or replacement of the entire log.

## 15. Current repository baseline and honest status

The repository already documents a single-host append-only worker lease log with fsync, hash chaining, lease heartbeats, bounded retries and approval re-verification. Its documentation explicitly says this is not multi-host consensus. The existing fleet plan describes 16 role calls, 72 static CI shards and a future logical 1,000-slot target; those numbers must not be conflated with active autonomous workers. W3-11 extends this foundation; it does not claim the distributed fractal fabric is already implemented.

## 16. Review checklist

- [ ] Contract and schemas versioned and reviewed.
- [ ] Five-scale parity demonstrated.
- [ ] Identity and capability grants cryptographically verified.
- [ ] Spawn/retire and recursive bounds tested.
- [ ] Memory replication and revocation tested.
- [ ] Message routing and idempotency tested.
- [ ] heavenzfire.event.v1 events anchored and replay verified.
- [ ] Consensus and Zach veto tested.
- [ ] Failure isolation and fencing tested.
- [ ] Capacity metrics distinguish logical slots from active workers.
- [ ] CI evidence bundle complete and immutable.
- [ ] Muse independent verification complete.
- [ ] Zach approval recorded for exact commit.
- [ ] No merge to main without a separate explicit authorization.
