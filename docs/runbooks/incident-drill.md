# Incident drill runbook

## Scope and safety

The automated drill suite is a deterministic simulation. It does not alter production runners, WAL files, credentials, quotas, or live replicas. Run environment-level fault injection only in an approved isolated staging environment with a verified backup and an operator present.

## Recovery sequence

1. **Runner outage:** stop dispatch in the isolated environment, preserve the durable committed queue, restore runner capacity, then replay queued work idempotently.
2. **Corrupt WAL:** stop writers, preserve the affected WAL and snapshots as evidence, reject invalid checksums/records, restore from the newest verified snapshot plus intact committed segments, then compare the recovered sequence and record IDs against the commit receipt ledger.
3. **Key compromise:** revoke the compromised key ID through the established key-lifecycle control plane, reject new writes signed by that key, rotate credentials through the approved process, and retain already committed records and audit receipts.
4. **Quota exhaustion:** stop admission without dropping accepted work, retain the deferred queue, replenish quota through the authorized operator path, and drain with idempotency keys.
5. **Divergence:** quarantine the divergent replica, retain both hashes and source receipts, restore from the authoritative committed journal, and require a matching state hash before readmission.

## Release-pack signoff

- [ ] Confirm merged PRs and base SHA from GitHub.
- [ ] Run incident drill and WAL regression tests.
- [ ] Confirm every manifest SHA-256 against the reviewed commit.
- [ ] Review CI checks and attach run URLs/receipts.
- [ ] Review secret-scan output.
- [ ] Confirm rollback is a revert and preserves WAL, snapshots, audit records, and key revocation.
- [ ] Record known limitations and operator approval before production use.

## Rollback

Revert the release merge commit. Do not delete or rewrite WAL, snapshots, audit records, quarantine entries, or key-revocation state. Re-run recovery verification after rollback.
