Hybrid runner

Additive transport selection and durable replay for LocalOrchestrator. Existing task approval, UF-TCP verification, leases and admission control remain authoritative.

ONLINE requires healthy network and hosted assigned capacity. DEGRADED means network is available but hosted queue exceeds threshold with zero assignments (or hosted capacity is unavailable); use a detected local Docker/act/self-hosted lane. OFFLINE means network is unavailable or no usable lane; persist jobs locally.

Inject bounded hosted queue/assignment, network, Docker, act and self-hosted-presence probes. Default decision budget is 4.5 seconds; repeated observations and minimum dwell prevent flapping.

Append-only JSONL WAL is fsync-backed and capped at 10,000 pending jobs. Every event has a hash-chain link and Ed25519 receipt. A new Ed25519 keypair is generated per receipt; public keys accompany receipts and private keys are never persisted.

Jobs require a stable caller-supplied idempotency key. dispatching is fsynced before submit; a crash before local acknowledgement replays the same payload and key. Exactly-once effects across a remote side-effect boundary require the receiving adapter to enforce idempotency. The WAL alone cannot promise exactly-once remote effects.

replay(submit) calls submit(payload, {id, idempotencyKey}). The adapter must deduplicate by key and keep credentials out of job payloads. No credentials, spend, runner provisioning or secret access is implemented.

snapshot() reports mode, queue depth/capacity, decision P95, switches, replay/ack counts, duplicate suppression, probe failures and WAL/receipt heads.
Test: node --test UnifiedField/LocalOrchestrator/hybrid-runner.test.cjs
