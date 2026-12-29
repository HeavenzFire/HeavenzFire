# Admission controller

The admission controller is a bounded, deterministic scheduler primitive for inference ingress.

- Token buckets are independent per service and Dot; optional quota ceilings are keyed by provider/service.
- Synchronous leases enforce global, per-service, and per-Dot concurrency limits. Every lease is idempotently released.
- Four bounded priority queues use weighted virtual finish times (8:4:2:1) and an aging override to prevent LOW starvation.
- Rejections return HTTP-429-compatible status and a bounded Retry-After value.
- Optional JSONL WAL writes are append+fsync and hash chained. Replay validates sequence, predecessor hashes, and event hashes; torn final records fail closed.
- Metrics include admitted, shed, queued, completed, active, queue depth by priority, and wait P95.

This module is process-local. A WAL provides durable decision evidence, not distributed locking or a distributed semaphore. Callers must share one controller instance per process and retain the existing worker-lease registry for cross-process ownership. A queue dequeue is a scheduling decision; callers remain responsible for claiming a task lease and committing task state before dispatch. Never mark a task running before its durable task/lease transition succeeds.

Run: `node --test UnifiedField/LocalOrchestrator/admission-controller.test.cjs`.
