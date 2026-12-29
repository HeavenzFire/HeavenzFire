'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  assertReadable, migrateDocument, verifyMigration, rollbackMigration,
  migrateSnapshot, migrateWalEntry
} = require('./schema-migration.cjs');

const v1 = (id, extra = {}) => ({
  schemaVersion: 1,
  payload: { id, state: 'ready' },
  createdAt: '2026-01-01T00:00:00.000Z',
  ...extra
});

test('legacy v1 snapshot and WAL records load on new code', () => {
  const snapshot = migrateSnapshot(v1('snapshot-1'), { dryRun: true });
  const wal = migrateWalEntry(v1('wal-1'), { dryRun: true });
  assert.equal(snapshot.document.schemaVersion, 1);
  assert.equal(wal.document.payload.id, 'wal-1');
  assert.equal(assertReadable(v1('legacy'), 2).schemaVersion, 1);
});

test('old schema reader safely rejects new schema version', () => {
  const migrated = migrateDocument(v1('new-data')).document;
  assert.throws(() => assertReadable(migrated, 1), /schema_version_newer_than_reader/);
});

test('unknown fields survive forward migration', () => {
  const source = v1('unknown', { futureField: { retained: true }, anotherExtension: 'keep' });
  const migrated = migrateDocument(source).document;
  assert.deepEqual(migrated.futureField, { retained: true });
  assert.equal(migrated.anotherExtension, 'keep');
  assert.deepEqual(migrated.payload, source.payload);
});

test('dry run is non-mutating and returns a deterministic preview checksum', () => {
  const source = v1('dry-run');
  const before = structuredClone(source);
  const a = migrateDocument(source, { dryRun: true });
  const b = migrateDocument(source, { dryRun: true });
  assert.deepEqual(source, before);
  assert.equal(a.dryRun, true);
  assert.equal(a.checksum, b.checksum);
  assert.equal(a.preview.schemaVersion, 2);
});

test('migration checksum is deterministic and detects tampering', () => {
  const source = v1('checksum');
  const a = migrateDocument(source).document;
  const b = migrateDocument(source).document;
  assert.equal(a.migration.checksum, b.migration.checksum);
  assert.equal(verifyMigration(a), true);
  a.payload.state = 'tampered';
  assert.throws(() => verifyMigration(a), /schema_migration_checksum_mismatch/);
  const rollbackTamper = migrateDocument(source).document;
  rollbackTamper.migration.rollbackSnapshot.payload.state = 'tampered';
  assert.throws(() => verifyMigration(rollbackTamper), /schema_migration_checksum_mismatch/);
});

test('rollback restores the exact pre-migration document', () => {
  const source = v1('rollback', { extension: ['a', 'b'] });
  const migrated = migrateDocument(source).document;
  assert.deepEqual(rollbackMigration(migrated), source);
});

test('audit events are emitted for apply and rollback', () => {
  const events = [];
  const migrated = migrateDocument(v1('audit'), { audit: (event) => events.push(event) }).document;
  rollbackMigration(migrated, { audit: (event) => events.push(event) });
  assert.deepEqual(events.map((event) => event.action), [
    'schema.migration.applied', 'schema.migration.rolled_back'
  ]);
  assert.equal(events[0].checksum, events[1].checksum);
});

test('10,000 entries migrate with zero loss or duplication', () => {
  const source = Array.from({ length: 10000 }, (_, i) => v1('entry-' + i));
  const migrated = source.map((entry) => migrateDocument(entry).document);
  const ids = migrated.map((entry) => entry.payload.id);
  assert.equal(migrated.length, 10000);
  assert.equal(new Set(ids).size, 10000);
  assert.equal(ids[0], 'entry-0');
  assert.equal(ids[9999], 'entry-9999');
  assert.ok(migrated.every((entry) => entry.schemaVersion === 2));
});

test('unsupported and malformed versions fail closed', () => {
  assert.throws(() => migrateDocument({ schemaVersion: 99, payload: {} }), /schema_version_newer_than_migrator/);
  assert.throws(() => migrateDocument({ schemaVersion: 1, payload: [] }), /schema_payload_invalid/);
});
