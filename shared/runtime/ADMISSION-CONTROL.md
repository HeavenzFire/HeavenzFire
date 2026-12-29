# Admission controller

The LocalOrchestrator admission controller provides bounded inference ingress and priority dispatch.

- Per-service and per-Dot token buckets plus optional provider quota ceilings.
- Global, per-service, and per-Dot concurrency semaphores with idempotent leases.
- CRITICAL/HIGH/NORMAL/LOW weighted virtual-finish queues (8:4:2:1); aging prevents LOW starvation. CRITICAL may evict lower-priority queued work when the bounded queue is full.
- Async admission waits for an eligible slot; queue overflow and rate/quota exhaustion return 429-compatible results and Retry-After.
- JSONL WAL is append+fsync and hash chained. Startup validates and replays event sequence, counters, quota consumption, and token-bucket history. A torn or oversized WAL fails closed.
- Metrics expose admitted, shed, queued, completed, active, queue depth by priority, and wait P95.

The controller and WAL are process-local. The WAL is durable admission-decision evidence, not a distributed semaphore. Existing worker-lease registry remains the cross-process ownership mechanism. The task ledger must still commit task state before inference starts; queued tasks remain approved until their admission lease is granted and the durable task transition succeeds.

Run: `node --test shared/runtime/admission-controller.test.cjs`.
