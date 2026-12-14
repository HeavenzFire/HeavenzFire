# W6-11 Ledger Hybrid — implementation evidence

- Repository: HeavenzFire/HeavenzFire
- Branch: feat/legion-swarm-ledger-event-v1
- Base commit: 6b4d8a49a79b20eef71ca9b88f0360a48fb89f2d
- Scope: additive secure-ledger extension; existing event-v1 protocol retained.
- Main branch: untouched; no merge or pull request created.

## Added
- `src/secure-ledger.mjs`: durable newline-delimited journal, exclusive single-writer lock, fsync append, strict replay, ML-DSA-65 provider contract, signed checkpoints, offline anchor queue, later publication adapter and fork/rollback comparison.
- `test/secure-ledger.test.mjs`: six protocol/recovery/security tests.
- `.github/workflows/legion-ledger.yml`: Node 24 CI for the focused test suite.

## Security limits
- ML-DSA-65 uses Node/OpenSSL KeyObjects when the runtime exposes `asymmetricKeyType === "ml-dsa-65"`; unsupported runtimes fail closed. The CI test fixture exercises the provider contract with a test-only deterministic signer; it does NOT prove a production ML-DSA implementation or key custody.
- Local anchors are signed and fsync-persisted; external anchoring requires a separately operated adapter and independent trust root.
- Hash chains are tamper-evident relative to a trusted head, not tamper-proof.
- Journal is single-writer using an exclusive lock file. Stale locks require operator inspection; no unsafe auto-steal.
- No live browser IndexedDB, cross-device sync, TPM, HSM, or external anchor service is claimed by this extension.

## Execution status
- Local execution: NOT RUN in this GitHub connector environment.
- GitHub Actions: pending trigger/readback after commit.
- Muse verification: NOT RUN.
- Zach approval: NOT GRANTED by this worker.
- Main merge: NOT PERFORMED.
