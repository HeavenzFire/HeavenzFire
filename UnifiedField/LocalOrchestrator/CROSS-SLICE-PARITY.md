# Cross-slice parity harness

`cross-slice-parity.cjs` verifies the boundaries between the already-merged schema migration, deterministic replay/quarantine, post-merge canary, WAL compactor, and signed audit ledger.

The harness checks:

- The legacy payload state hash equals the payload state hash produced by the non-mutating schema-migration preview. Migration metadata is intentionally excluded from the application-state hash.
- Offline and online replay adapters produce the same deterministic state hash under the same seed and injected clock.
- The canary gate decision is stable for identical inputs and retains the explicit `PROMOTE` / `ROLLBACK` decision.
- The compactor preview declares its read-only contract and supplies the predicted entry and disk-size measurements.
- Every slice result is appended to the existing signed audit ledger and the resulting chain verifies. Any parity mismatch is durably quarantined through the existing replay-quarantine ledger; when the audit adapter is configured, quarantine is also mirrored into the signed audit chain.

Run:

```sh
node --test UnifiedField/LocalOrchestrator/cross-slice-parity.test.cjs
node --test UnifiedField/LocalOrchestrator/wal-compaction.test.cjs
```

This is a deterministic adapter-level parity harness. It does not claim that an external production online service, deployment, or live rollback endpoint is wired.
