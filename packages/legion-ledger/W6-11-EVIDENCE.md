# W6-11 Ledger Hybrid — implementation evidence

- Repository: HeavenzFire/HeavenzFire
- Branch: feat/legion-swarm-ledger-event-v1
- Verified commit: pending final CI commit SHA
- Prior tested commit: d31398c9ec9fe4680b101d56c7476d21668e4355
- Main branch: untouched; no merge or pull request created.

## Added
- `src/secure-ledger.mjs`: durable newline-delimited journal, exclusive single-writer lock, fsync append, strict replay, ML-DSA-65 OpenSSL provider, signed checkpoints, offline anchor queue, later publication adapter and fork/rollback comparison.
- `test/secure-ledger.test.mjs`: six deterministic protocol/recovery/security tests plus a real OpenSSL ML-DSA-65 test when the runtime supports key generation.
- Existing `test/ledger.test.js` is included in the focused CI command.
- `.github/workflows/legion-ledger.yml`: Node 24 CI.

## Measured execution
- First CI run: 4 passed / 2 failed. Failure isolated to a pre-existing over-escaped ISO timestamp regular expression in `src/ledger.js`.
- Corrected timestamp validator in the branch.
- Second CI run, run ID 49400280537, commit d31398c9ec9fe4680b101d56c7476d21668e4355: 6 passed / 0 failed; Node v24.22.3; test duration 62.283394 ms. This run executed the secure extension tests only.
- Expanded baseline + extension suite attempt on 7d27af93c1626b62483cafc232c5ef2b0f080919 failed before test execution because the commit tree omitted the pre-existing src subtree. The next repair commit restores the complete original tree and reruns the suite.

## Security limits
- Test-only deterministic provider is not PQ cryptography. The production provider accepts only OpenSSL ML-DSA-65 KeyObjects and fails closed if unavailable; actual signature test is skipped only if the runtime lacks ML-DSA-65 key generation.
- External anchoring requires a separately operated adapter and independent trust root.
- Hash chains are tamper-evident relative to a trusted head, not tamper-proof.
- Journal is single-writer using an exclusive lock file. Stale locks require operator inspection; no unsafe auto-steal.
- No live browser IndexedDB, cross-device sync, TPM, HSM, or external anchor service is claimed.

## Governance
- Muse verification: NOT RUN.
- Zach approval: NOT GRANTED by this worker.
- Main merge: NOT PERFORMED.
