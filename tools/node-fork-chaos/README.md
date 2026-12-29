# Node fork chaos proof (sandbox-direct)

Dependency-free Node.js 20+ chaos harness. Run `node tests.js`; it performs focused fault-contract checks and then starts the real forked integration run (`32` concurrent child workers, `10,000` Dots). The harness is independent of the production launch entrypoint and does not claim production deployment attestation.

The coordinator owns leases and WAL commits. Workers only compute deterministic SHA-256 task results and return IPC messages. Every task commit is fenced by the coordinator-issued lease epoch; a duplicate committed Dot is ignored. Worker wall clocks are intentionally skewed by +/-24 hours and are recorded only as diagnostics; lease validity never depends on worker wall time.

Chaos exercised:
- SIGKILL four active workers; requeue their uncommitted leases and spawn replacements.
- Delay one IPC result until its lease is revoked, then reject the stale result.
- Replay committed IPC messages and reject duplicates.
- Inject ENOSPC into the coordinator's actual WAL commit path; fail closed without changing WAL length, then resume after the simulated fault is removed.
- Append an incomplete WAL tail and verify recovery truncates only the unterminated tail.
- Verify 10,000 complete, unique Dot IDs and an Ed25519-signed proof.

`chaos-proof.json` is the measured signed result. The private Ed25519 key is generated in memory for each run and is not persisted. `chaos.wal` is generated locally and intentionally not committed; the proof contains its SHA-256 digest. No inference, model pulls, network calls, secrets, or spend.

```sh
node tests.js
```
