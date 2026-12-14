# W3-7 — Fractal Legion Consensus Protocol
Version: 0.1.0 | Status: reference specification
Repository: HeavenzFire/HeavenzFire
Branch: worker/w3-7-fractal-consensus
Ledger: heavenzfire.event.v1

## 1. Purpose and trust model
This protocol defines hierarchical Byzantine-fault-tolerant consensus across quantum, nano, micro, cell, and macro scopes. Every scope runs the same state machine against an explicit membership snapshot. Child certificates are verified evidence, never extra voting weight. Consensus does not itself authorize external side effects.

Assumptions: collision-resistant hashes; unforgeable signatures; deterministic canonical serialization; immutable membership epochs; at most f Byzantine independent root identities in a committee of N=3f+1; honest validators persist locks before acknowledging votes. Safety holds under arbitrary message delay. Liveness requires eventual synchrony, a reachable quorum, and any required human approval.

A validator identity is bound to a root identity. Descendants sharing a root count once. If independence of identities cannot be established, the BFT quorum claim is invalid.

## 2. Hierarchy
- Quantum: atomic evidence and assertion validation.
- Nano: local aggregation and quantum certificate verification.
- Micro: worker cohort decisions.
- Cell: cross-cohort reconciliation.
- Macro: legion-wide decision.

Each scope has an explicit validator set, epoch digest, height, round, and policy. Parent scopes verify child certificates, signatures, scope, epoch, proposal digest, expiry, and policy. Child count never increases voting power. A validator votes at most once per epoch/scope/height/round/phase. Persist locks across restart.

## 3. Quorum
For N=3f+1, quorum Q=2f+1. Quorum intersection is at least 2Q-N=f+1, so any two quorums intersect in at least one honest validator when at most f are Byzantine. Examples: N=4,Q=3; N=7,Q=5; N=10,Q=7; N=13,Q=9. N=10 is valid because 10=3(3)+1; do not round percentages or weaken thresholds. Committees below four require a separately specified and proven profile.

## 4. Proposal → vote → commit
### Proposal
1. Build immutable canonical payload.
2. Compute SHA-256 over a domain-separated canonical representation.
3. Validate schema, proposer authority, membership epoch, monotonic height, expiry, policy, parent certificates, and deterministic preconditions.
4. Append consensus.proposed before soliciting votes.
5. Any decision-relevant mutation creates a new proposal digest.

### Vote / prepare
1. Every validator independently checks payload and evidence.
2. Emit signed PREPARE, REJECT, or ABSTAIN with reason.
3. Verify identity, root binding, signature, epoch, scope, height, round, digest, and duplicate status.
4. A prepare QC requires Q distinct eligible root identities.
5. Persist a lock on the prepared digest. Honest validators do not prepare a conflicting digest at the same height/round.

### Commit / finalize
1. After prepare QC, validators sign COMMIT for the same digest.
2. Commit QC requires Q distinct eligible identities.
3. Verify both QCs, epoch, lock, height, expiry, and any Zach gate.
4. Append consensus.committed with both certificate digests.
5. Finality is within the stated fault assumptions. Corrections use compensating events, never history rewrites.

Timeout is not a vote. Round change carries the highest valid lock/QC. If evidence conflicts or is incomplete, halt the height and preserve evidence.

## 5. Byzantine and dissent handling
- Equivocation: retain both signed conflicting messages; emit consensus.equivocation_detected; quarantine identity for the epoch under deterministic evidence rules.
- Invalid signature, stale epoch, replay, duplicate, wrong scope: reject and do not count.
- Conflicting lock: refuse proposal and emit LOCK_CONFLICT.
- Partition or missing quorum: remain PENDING/HOLD; never speculate a commit.
- Minority dissent: preserve signed objection, reason, evidence references, and optional alternative proposal.
- Evidence dispute: CHALLENGED; pause irreversible execution pending resolution.
- Flooding: per-identity rate limits, bounded payloads, replay windows, and bounded evidence storage. Never lower quorum as fallback.

A Byzantine participant may lie, withhold, equivocate, or delay; it cannot forge signatures or multiply its root identity.

## 6. Zach approval and veto
Classify proposals as OPEN, PROTECTED, or PROHIBITED.
- OPEN: valid prepare and commit QCs are sufficient for protocol commit.
- PROTECTED: valid commit QC plus separate Zach approval bound to exact proposal digest, epoch, action class, expiry, and policy version.
- PROHIBITED: reject before voting; neither quorum nor Zach can authorize it.

Zach approval is not a validator vote and cannot replace quorum. Zach veto is a signed terminal gate record for the exact digest. It blocks execution despite unanimous votes. Re-proposal requires a materially changed digest and fresh review; old veto remains in history. Missing, expired, or invalid approval means HOLD. Emergency stop freezes the affected scope until a separately authenticated release.

## 7. heavenzfire.event.v1 ledger
Append-only, hash-chained events:
consensus.proposed, consensus.vote_recorded, consensus.qc_formed, consensus.round_changed, consensus.dissent_recorded, consensus.equivocation_detected, consensus.challenged, consensus.zach_approved, consensus.zach_vetoed, consensus.committed, consensus.aborted, consensus.execution_authorized, consensus.execution_result.

Required fields: event_id, event_type, schema_version, occurred_at, scope, epoch, height, round, proposal_digest, actor_id, root_identity, payload, previous_event_hash, event_hash, signature. Use RFC 8785/JCS canonical JSON or a strictly versioned equivalent; domain-separated SHA-256; Ed25519 signatures. Hash chaining proves tamper evidence, not payload truth or ledger availability. Replicate ledger heads among independent custodians and publish signed checkpoints.

Do not place secrets, credentials, unnecessary personal data, or unbounded binary evidence in events. Store content-addressed evidence separately with access controls and retention rules; anchor digest and provenance.

## 8. Proof sketches
Safety: For N=3f+1 and Q=2f+1, any two quorums intersect in at least f+1 identities. At most f are Byzantine, so at least one honest validator is in the intersection. Honest validators persist locks and refuse conflicting prepares; round-change carries the highest lock forward. Therefore two conflicting values cannot both obtain valid commit certificates under these assumptions. This is a proof sketch, not a machine-checked proof.

Liveness: Under eventual synchrony, a stable leader eventually communicates with at least Q validators; honest validators complete validation and collect prepare and commit QCs. Liveness is not guaranteed during indefinite partition or withheld Zach approval. Human-gated actions intentionally sacrifice liveness rather than bypass authorization.

Limits: claims fail if identities are Sybil/correlated beyond f, keys are compromised, locks are not durable, canonicalization differs, or implementation violates the state machine. Formal verification and adversarial testing are required before production.

## 9. Integrations
Sophia: supplies structured recommendations, confidence, evidence references, and uncertainty. Advisory output only; never a vote, QC, Zach approval, or execution capability.
Lucifer: adversarial verifier for policy, signatures, quorum arithmetic, replay, equivocation, conflicting locks, and evidence. May CHALLENGE/REJECT with reproducible evidence; cannot mint approvals or rewrite history.
Oasis: displays proposal, votes, dissent, QCs, gate status, and ledger verification. Execution controls remain disabled until commit QC, required Zach approval, and independent capability authorization. Distinguish PENDING, CHALLENGED, VETOED, COMMITTED, ABORTED, EXECUTION_AUTHORIZED.

## 10. Operational controls
Version membership and policy by digest. Rotate/revoke keys only through explicit epoch transitions. Persist locks before acknowledging votes. Enforce monotonic heights, idempotency keys, bounded payloads, replay protection, and rate limits. Separate consensus, authorization, and execution. Require two-person review for membership/key-policy changes. Do not merge this worker branch to main.

## 11. Acceptance criteria
1. Canonical proposal digest is deterministic.
2. Duplicate identity cannot increase quorum.
3. Below-threshold or stale-epoch QCs fail.
4. Conflicting commit certificates cannot be formed in the fault model.
5. Equivocation is detected and preserved.
6. Partitions never produce speculative commits.
7. Zach veto blocks execution despite unanimous votes.
8. Protected actions require QC and digest-bound approval.
9. Every transition is hash chained and signature-verifiable.
10. Sophia/Lucifer/Oasis cannot impersonate validator or Zach roles.
11. Restart/replay preserves locks and rejects stale messages.
12. main remains untouched.

## 12. Verification status
This branch is intended to hold a specification, schema, reference model, and deterministic simulation tests. Passing reference tests is not production readiness. Muse must independently verify cryptographic integration and fault assumptions. Zach must approve protected policy and integration before release.
