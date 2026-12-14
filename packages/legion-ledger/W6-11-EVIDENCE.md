# W6-11 Ledger Hybrid — execution evidence

## Identity
- Repository: `HeavenzFire/HeavenzFire`
- Branch: `feat/legion-swarm-ledger-event-v1`
- Implementation commit tested: `4ecad99ca653fdb85fdf92807911764af2f721ec`
- Evidence/documentation is maintained in this branch; no merge or pull request was created.
- Main branch: untouched.

## Delivered
- Existing `heavenzfire.event.v1` protocol retained and its ISO timestamp validator corrected.
- Existing schema, canonical JSON, SHA-256 event chain, fractal worker address, deterministic replay, JSONL import/export, and projections preserved.
- `packages/legion-ledger/src/secure-ledger.mjs`: fsync-backed append journal, exclusive writer lock, strict replay, truncated-tail detection, ML-DSA-65 OpenSSL provider, signed checkpoints, local offline anchor journal, delayed publication adapter, and anchor fork/rollback comparison.
- `packages/legion-ledger/test/secure-ledger.test.mjs`: six durability/security tests plus a real ML-DSA-65 key/sign/verify test.
- Existing `packages/legion-ledger/test/ledger.test.js` fixtures repaired to match required v1 event payloads, Node 24 WebCrypto behavior, and the actual test-vector path.
- Focused CI workflow: `.github/workflows/legion-ledger.yml`.

## Measured verification
- GitHub Actions run: `49400949015`
- Run URL: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400949015
- Commit under test: `4ecad99ca653fdb85fdf92807911764af2f721ec`
- Runtime: Node.js `v24.22.3`
- Command: `node --test packages/legion-ledger/test/ledger.test.js packages/legion-ledger/test/secure-ledger.test.mjs`
- Result: **14 passed, 0 failed, 0 skipped**
- Test process duration: **92.386398 ms**
- The real OpenSSL ML-DSA-65 key generation/signature verification test executed and passed; it was not skipped.
- The first CI attempt exposed the over-escaped timestamp regex; the corrected validator then passed the complete base + extension suite.

## Security and deployment limits
- ML-DSA-65 is exercised with ephemeral CI-generated keys. Production key generation, rotation, secure storage, HSM/TPM integration, and signer authorization policy are not deployed.
- Local offline anchors are signed and fsync-persisted. A remote anchor provider must be separately deployed and independently trusted; the included adapter is an integration boundary, not a live external anchor.
- Hash chaining is tamper-evident relative to a trusted head, not tamper-proof.
- The journal is single-writer via an exclusive lock file. Stale locks require operator inspection; no unsafe lock stealing is implemented.
- Cross-device sync, distributed multi-writer consensus, browser IndexedDB integration, and independent external timestamping remain unverified.
- Test success does not establish production deployment or operational key custody.

## Governance
- Muse verification: **NOT RUN**.
- Zach approval: **NOT GRANTED by this worker**.
- Main merge: **NOT PERFORMED**.
