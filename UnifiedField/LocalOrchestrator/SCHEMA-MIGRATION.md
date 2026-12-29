# Schema migration compatibility

The v1-to-v2 migration helper is an additive compatibility primitive for snapshot and WAL document envelopes. It does not silently rewrite files or apply a migration at startup.

- New readers accept schema versions 1 and 2 during the compatibility window.
- A v1 reader rejects v2 data before interpreting the payload.
- Unknown top-level fields are retained through migration.
- Dry-run returns a deterministic preview and SHA-256 migration checksum without mutating the input.
- Applied migrations retain a checksummed rollback snapshot; rollback verifies the migration record before restoring the exact v1 document.
- Optional audit callbacks receive migration-applied and migration-rolled-back events.
- Unsupported versions and malformed envelopes fail closed.

Run: `node --test UnifiedField/LocalOrchestrator/schema-migration.test.cjs`

The module exposes snapshot and WAL adapters. Integration into a production persistence writer/reader remains an explicit follow-up; this slice does not claim automatic migration of existing on-disk stores.
