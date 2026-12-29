# Independent orchestrator kill/restart proof

Classification: **independent-equivalent sandbox reproduction; not production-entrypoint proof**.

A Node.js 22 sandbox reproduction exercised 10,000 logical Dots with 128 forked workers, a durable append-only WAL, a stable service namespace, Ed25519 terminal receipts, an orchestrator SIGKILL, and a restart against the same state directory.

Measured result: 515 terminal receipts existed at the kill; the restarted process completed the remaining work. Final result: 10,000/10,000 unique and verified receipts, zero missing, zero duplicates, zero errors; 128 distinct worker PIDs; recovery elapsed 11,005 ms; latency p50 14 ms, p95 16 ms, max 79 ms; WAL sequence 20,256.

The original sandbox proof artifact SHA-256 is `60f8981dd5391c38792410f5dab139eed9c571f4b3fafef1abe95abac2eac04b`. Its Ed25519 signature was verified in the sandbox package. This repository commit preserves the measured JSON and summary; it does not claim that this compact repository copy is the signed original payload.

No inference was performed, no model endpoint was contacted, and no model was downloaded.

**Acceptance gate still open:** run the exact repository `tools/swarm/launch-10k.cjs` entrypoint and imported production orchestrator modules through SIGKILL/restart, then publish that separate result.