# ADR-0001: Index PeerLink Lease Expiration and Ownership

ID: ADR-0001
Title: Index PeerLink Lease Expiration and Ownership
Status: Accepted
Date: 2026-12-06
Owner: HeavenzFire repository maintainers
Scope: UnifiedField/PeerLink
Category: performance-and-reliability
Tags: peerlink, leases, heap, indexing, durability, fencing, privacy
Applies when: The PeerLink hub schedules lease expiration, extends worker leases, or requeues expired tasks.
Supersedes: none
Superseded by: none
Gist: Maintain derived in-memory lease indexes so expiration and heartbeat work scale with active leases while preserving journal-first transitions, fencing, and FIFO retry order.

## Context

At the reviewed base commit `1128a3ec852e032e6cc9a7947f03e60ab98efbf4`, `expireLeases()` scans every task on poll and heartbeat. Heartbeats also scan every task to find leases owned by one peer. The coordinator already uses an append-only JSONL journal, fsyncs claim and result events before exposing state transitions, assigns monotonically increasing fencing tokens, and requeues expired tasks at the FIFO tail.

The optimization must not weaken those correctness properties. The indexes are derived process-local state, not a new source of truth. On restart, in-progress leases are already replayed as queued; therefore no lease index or credential needs to be persisted.

## Decision

Maintain:
- `leasedTasksByPeer: Map<peerId, Set<taskId>>` for heartbeat work proportional to that peer's active leases.
- A binary min-heap of expiry snapshots `{ task_id, peer_id, lease_until, fence_token }` for next-expiry scheduling.

On claim, append and fsync `task_claimed` first, then mutate task state, add the task to the peer set, and push an expiry snapshot. On heartbeat, expire due leases first, then extend only the authenticated peer's current leases and push fresh snapshots. Old snapshots are discarded lazily when their task, peer, deadline, or fencing token no longer matches current state.

For a due valid heap root, append and fsync `task_requeued` before removing the root or mutating task state. If the append fails, leave the root and lease state unchanged so a later poll or heartbeat can retry. After a successful append, remove the task from its peer set, mark it queued, clear ownership/deadline, and append it to the FIFO tail.

Remove peer-index membership only after a successful durable result append. Maintain `activeLeaseCount` incrementally when peer-set membership is added or removed, so checking the compaction threshold is O(1). Compact stale heap entries only when heap length exceeds `max(64, activeLeaseCount * 4)`, rebuilding from current peer lease sets. Rebuild no indexes from credentials and persist no new peer/session data.

## Invariants

- The journal remains the durable source of task lifecycle truth; indexes are disposable derived state.
- Every ownership-changing journal event is appended and fsynced before the corresponding in-memory state transition.
- Failed `task_requeued` append leaves the due heap root and leased task retryable and does not enqueue the task.
- Heartbeats extend only leases currently owned by the authenticated peer and never revive an expired lease.
- A stale heap snapshot cannot expire or alter a task with a newer deadline or fencing token.
- Fencing tokens remain monotonic per task; expired tasks re-enter the FIFO tail.
- Heap compaction changes no task state or queue order.
- No credentials, prompts, personal data, or peer session tokens are added to the journal or indexes.
- This optimization grants no new worker permissions and does not change protocol schemas or public endpoints.

## Alternatives

- Chosen: process-local peer sets plus a min-heap with lazy stale-entry removal and bounded compaction. It avoids full task scans while keeping the journal authoritative.
- Rejected: scan all tasks on each heartbeat/poll. Simple but work scales with total task history, not active leases.
- Rejected: persist lease indexes. They are derivable and would create a second recovery surface and additional sensitive state.
- Rejected: eagerly delete arbitrary heap entries on every heartbeat. A binary heap does not support cheap arbitrary removal without a separate mutable-index structure.

## Consequences

- Benefit: expiry checks become proportional to due heap entries; heartbeat work becomes proportional to the peer's active leases.
- Tradeoff: heartbeat creates stale heap snapshots; threshold-based compaction bounds retained stale entries.
- Risk: incorrect ordering around journal failures could lose or duplicate lease transitions. Tests must inject requeue append failures and verify retryability.
- Performance claims remain unverified until representative benchmarks compare identical task/lease populations and report environment and distributions. Algorithmic complexity alone is not a measured speedup.

## Acceptance

- Tests prove stale heartbeat snapshots do not expire an extended lease.
- Tests prove due leases requeue at FIFO tail with the next fencing token.
- Tests inject a failed `task_requeued` append and prove the root and lease remain retryable.
- Tests prove one peer's heartbeat does not extend another peer's leases.
- Existing PeerLink protocol, restart, process-crash, transport-interruption, and partition tests remain green in CI.
- The PR reports source-level changes, CI evidence, and explicit absence of physical-device or production-performance claims.
