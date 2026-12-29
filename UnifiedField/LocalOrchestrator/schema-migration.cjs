'use strict';

const crypto = require('node:crypto');

const CURRENT_SCHEMA_VERSION = 2;
const MIN_COMPATIBLE_SCHEMA_VERSION = 1;
const MAX_COMPATIBLE_SCHEMA_VERSION = 2;

function clone(value) {
  return structuredClone(value);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function checksum(value) {
  return crypto.createHash('sha256').update(canonical(value)).digest('hex');
}

function assertDocument(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new TypeError('schema_document_invalid');
  }
  if (!Number.isSafeInteger(document.schemaVersion)) {
    throw new Error('schema_version_missing_or_invalid');
  }
  if (!document.payload || typeof document.payload !== 'object' || Array.isArray(document.payload)) {
    throw new Error('schema_payload_invalid');
  }
}

function assertReadable(document, readerVersion = CURRENT_SCHEMA_VERSION) {
  assertDocument(document);
  if (document.schemaVersion > readerVersion) {
    throw new Error('schema_version_newer_than_reader');
  }
  if (document.schemaVersion < MIN_COMPATIBLE_SCHEMA_VERSION) {
    throw new Error('schema_version_unsupported');
  }
  if (document.schemaVersion > MAX_COMPATIBLE_SCHEMA_VERSION) {
    throw new Error('schema_version_unsupported');
  }
  return clone(document);
}

function migrationMaterial(fromVersion, toVersion, document) {
  return { fromVersion, toVersion, document };
}

function planMigration(input) {
  assertDocument(input);
  const source = clone(input);
  if (source.schemaVersion > CURRENT_SCHEMA_VERSION) throw new Error('schema_version_newer_than_migrator');
  if (source.schemaVersion < MIN_COMPATIBLE_SCHEMA_VERSION) throw new Error('schema_version_unsupported');
  if (source.schemaVersion === CURRENT_SCHEMA_VERSION) {
    return Object.freeze({
      fromVersion: source.schemaVersion,
      toVersion: CURRENT_SCHEMA_VERSION,
      changed: false,
      checksum: checksum(source),
      preview: source
    });
  }
  if (source.schemaVersion !== 1) throw new Error('schema_migration_path_missing');

  const migrated = {
    ...source,
    schemaVersion: 2,
    payload: clone(source.payload)
  };
  const material = {
    ...migrationMaterial(1, 2, migrated),
    rollbackSnapshot: source
  };
  const digest = checksum(material);
  migrated.migration = {
    fromVersion: 1,
    toVersion: 2,
    checksum: digest,
    rollbackSnapshot: source
  };
  return Object.freeze({
    fromVersion: 1,
    toVersion: 2,
    changed: true,
    checksum: digest,
    preview: migrated
  });
}

function migrateDocument(input, options = {}) {
  const plan = planMigration(input);
  if (!plan.changed) return { document: clone(plan.preview), dryRun: Boolean(options.dryRun), checksum: plan.checksum, changed: false };

  if (options.dryRun) {
    return { document: clone(input), dryRun: true, checksum: plan.checksum, changed: true, preview: clone(plan.preview) };
  }

  const document = clone(plan.preview);
  if (typeof options.audit === 'function') {
    options.audit({
      action: 'schema.migration.applied',
      fromVersion: plan.fromVersion,
      toVersion: plan.toVersion,
      checksum: plan.checksum
    });
  }
  return { document, dryRun: false, checksum: plan.checksum, changed: true };
}

function verifyMigration(document) {
  assertDocument(document);
  const record = document.migration;
  if (!record || record.fromVersion !== 1 || record.toVersion !== 2 || typeof record.checksum !== 'string') {
    throw new Error('schema_migration_record_invalid');
  }
  const { migration, ...documentWithoutMigration } = document;
  const material = {
    ...migrationMaterial(1, 2, documentWithoutMigration),
    rollbackSnapshot: migration.rollbackSnapshot
  };
  if (checksum(material) !== record.checksum) throw new Error('schema_migration_checksum_mismatch');
  return true;
}

function rollbackMigration(document, options = {}) {
  verifyMigration(document);
  const restored = clone(document.migration.rollbackSnapshot);
  assertDocument(restored);
  if (restored.schemaVersion !== 1) throw new Error('schema_rollback_snapshot_invalid');
  if (typeof options.audit === 'function') {
    options.audit({
      action: 'schema.migration.rolled_back',
      fromVersion: document.schemaVersion,
      toVersion: restored.schemaVersion,
      checksum: document.migration.checksum
    });
  }
  return restored;
}

function migrateSnapshot(snapshot, options = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new TypeError('snapshot_invalid');
  return migrateDocument(snapshot, options);
}

function migrateWalEntry(entry, options = {}) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new TypeError('wal_entry_invalid');
  return migrateDocument(entry, options);
}

module.exports = {
  CURRENT_SCHEMA_VERSION,
  MIN_COMPATIBLE_SCHEMA_VERSION,
  MAX_COMPATIBLE_SCHEMA_VERSION,
  canonical,
  checksum,
  assertReadable,
  planMigration,
  migrateDocument,
  verifyMigration,
  rollbackMigration,
  migrateSnapshot,
  migrateWalEntry
};
