# Sandbox-direct 64 x 10,000 swarm API proof

This is an isolated, reproducible Node.js sandbox harness. It is not the production `UnifiedField/LocalOrchestrator` service and does not establish production readiness or peer-failover/kill-restart proof.

## Execute

```sh
node tools/swarm-proof/server.cjs
node tools/swarm-proof/verify-proof.cjs artifacts/swarm-proof/swarm-proof.json
```

The harness starts a loopback HTTP API, rejects unauthenticated launch requests, accepts an authenticated `POST /swarm/launch` for exactly 64 forked child processes and 10,000 Dots, verifies idempotent replay, and writes an Ed25519-signed aggregate receipt proof plus the JSONL receipt set. The test credential is generated ephemerally at runtime and is not stored in the repository.

The signed proof attests to this sandbox run only. The production API's own integration test and exact-entrypoint recovery gate remain separate validations.
