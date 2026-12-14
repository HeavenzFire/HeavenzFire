# IOT-6 Evidence Packet

- Repository: HeavenzFire/HeavenzFire
- Branch: worker/iot-6-offline-online-hybrid-sync-ledger-20261214
- Scope: event protocol, deterministic CRDT merge, local outbox, explicit-origin transport gate, hash-chain ledger, same-origin service worker.
- Test command: `node --test packages/iot-sync/test/iot-sync.test.mjs`
- Expected test cases: 8 (schema validation, convergence/order independence, replay/idempotence and collision, ledger mutation detection, offline queue/ack, default-deny egress, allowlisted send/redirect policy, device boundary).
- Execution status: source and tests committed; test execution has not been performed in this GitHub-only workflow.
- Security status: no external endpoint contacted by this implementation task; no remote server credentials or device secrets stored.
- Review status: awaiting Muse verification and Zach approval. No merge to main authorized.
- Limitations: see packages/iot-sync/README.md.
