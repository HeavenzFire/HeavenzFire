'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const SCHEMA_VERSION = 1;
const SOURCE_COMMIT = /^[0-9a-f]{40,64}$/i;
const canonical = value => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  throw new TypeError('snapshot_state_must_be_json');
};
const encode = value => JSON.stringify(canonical(value));
const hash = value => crypto.createHash('sha256').update(encode(value)).digest('hex');
function syncDirectory(directory) {
  let fd;
  try { fd = fs.openSync(directory, 'r'); fs.fsyncSync(fd); }
  catch (error) { if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES'].includes(error.code)) throw error; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function atomicWrite(filePath, content) {
  const tempPath = filePath + '.tmp-' + crypto.randomUUID();
  const fd = fs.openSync(tempPath, 'wx', 0o600);
  try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tempPath, filePath);
  syncDirectory(path.dirname(filePath));
}
function isoDate(value) {
  const date = value === undefined ? new Date() : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('snapshot_created_at_invalid');
  return date.toISOString();
}
function snapshotBody(state, sequence, sourceCommit, createdAt) {
  return { schemaVersion: SCHEMA_VERSION, sequence, createdAt, sourceCommit, stateHash: hash(state), state };
}
function validateEnvelope(envelope) {
  if (!envelope || typeof envelope !== 'object' || !envelope.manifest || !Object.hasOwn(envelope, 'state')) throw new Error('snapshot_envelope_invalid');
  const m = envelope.manifest;
  if (m.schemaVersion !== SCHEMA_VERSION) throw new Error('snapshot_schema_incompatible');
  if (!Number.isSafeInteger(m.sequence) || m.sequence < 0) throw new Error('snapshot_sequence_invalid');
  if (typeof m.createdAt !== 'string' || !Number.isFinite(Date.parse(m.createdAt)) || new Date(m.createdAt).toISOString() !== m.createdAt) throw new Error('snapshot_created_at_invalid');
  if (typeof m.sourceCommit !== 'string' || !SOURCE_COMMIT.test(m.sourceCommit)) throw new Error('snapshot_source_commit_invalid');
  const state = canonical(envelope.state);
  const body = snapshotBody(state, m.sequence, m.sourceCommit, m.createdAt);
  if (m.stateHash !== body.stateHash) throw new Error('snapshot_state_hash_mismatch');
  if (m.checksum !== hash(body)) throw new Error('snapshot_checksum_mismatch');
  return { manifest: { ...m }, state, stateHash: body.stateHash };
}
function readSnapshot(snapshotPath) {
  let envelope;
  try { envelope = JSON.parse(fs.readFileSync(path.resolve(snapshotPath), 'utf8')); }
  catch (error) { if (error instanceof SyntaxError) throw new Error('snapshot_json_invalid'); throw error; }
  return validateEnvelope(envelope);
}
function readStore(storePath) {
  const root = path.resolve(storePath);
  const stateFile = JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const verified = validateEnvelope({ manifest, state: stateFile.state });
  if (!stateFile || stateFile.sequence !== verified.manifest.sequence ||
      stateFile.stateHash !== verified.stateHash) throw new Error('restored_store_integrity_invalid');
  return { sequence: stateFile.sequence, state: verified.state, stateHash: verified.stateHash, manifest: verified.manifest };
}
function createSnapshot({ snapshotPath, state, sequence, sourceCommit, createdAt }) {
  if (!snapshotPath) throw new TypeError('snapshot_path_required');
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new TypeError('snapshot_sequence_invalid');
  if (typeof sourceCommit !== 'string' || !SOURCE_COMMIT.test(sourceCommit)) throw new TypeError('snapshot_source_commit_invalid');
  const normalized = canonical(state);
  const body = snapshotBody(normalized, sequence, sourceCommit, isoDate(createdAt));
  const manifest = { schemaVersion: body.schemaVersion, sequence: body.sequence, createdAt: body.createdAt, sourceCommit: body.sourceCommit, stateHash: body.stateHash, checksum: hash(body) };
  const target = path.resolve(snapshotPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) throw new Error('snapshot_path_already_exists');
  atomicWrite(target, encode({ manifest, state: normalized }) + '\n');
  return Object.freeze({ snapshotPath: target, manifest: Object.freeze({ ...manifest }) });
}
function restoreSnapshot({ snapshotPath, storePath }) {
  if (!snapshotPath || !storePath) throw new TypeError('snapshot_and_store_paths_required');
  const verified = readSnapshot(snapshotPath);
  const target = path.resolve(storePath), parent = path.dirname(target);
  fs.mkdirSync(parent, { recursive: true });
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('restore_target_symlink_rejected');
  const stage = path.join(parent, '.' + path.basename(target) + '.restore-' + crypto.randomUUID());
  const rollbackPath = target + '.previous-' + crypto.randomUUID();
  fs.mkdirSync(stage, { mode: 0o700 });
  let previousMoved = false;
  try {
    atomicWrite(path.join(stage, 'state.json'), encode({ sequence: verified.manifest.sequence, state: verified.state, stateHash: verified.stateHash }) + '\n');
    atomicWrite(path.join(stage, 'manifest.json'), encode(verified.manifest) + '\n');
    const staged = readStore(stage);
    if (staged.stateHash !== verified.stateHash || staged.sequence !== verified.manifest.sequence) throw new Error('restore_staging_verification_failed');
    syncDirectory(stage);
    if (fs.existsSync(target)) { fs.renameSync(target, rollbackPath); previousMoved = true; }
    try { fs.renameSync(stage, target); }
    catch (error) {
      if (previousMoved) { fs.renameSync(rollbackPath, target); previousMoved = false; syncDirectory(parent); }
      throw error;
    }
    try { syncDirectory(parent); }
    catch (error) {
      const failedActivation = target + '.activation-failed-' + crypto.randomUUID();
      fs.renameSync(target, failedActivation);
      if (previousMoved) { fs.renameSync(rollbackPath, target); previousMoved = false; }
      fs.rmSync(failedActivation, { recursive: true, force: true });
      syncDirectory(parent);
      throw error;
    }
    return Object.freeze({ sequence: staged.sequence, stateHash: staged.stateHash, recordCount: Array.isArray(staged.state) ? staged.state.length : null, rollbackPath: previousMoved ? rollbackPath : null });
  } catch (error) {
    if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}
function rollbackRestore({ storePath, rollbackPath }) {
  if (!storePath || !rollbackPath) throw new TypeError('store_and_rollback_paths_required');
  const target = path.resolve(storePath), previous = path.resolve(rollbackPath);
  if (path.dirname(target) !== path.dirname(previous)) throw new Error('rollback_must_share_store_parent');
  if (!fs.existsSync(target) || !fs.existsSync(previous)) throw new Error('rollback_snapshot_unavailable');
  readStore(previous);
  const failedPath = target + '.rolled-back-' + crypto.randomUUID();
  fs.renameSync(target, failedPath);
  try { fs.renameSync(previous, target); syncDirectory(path.dirname(target)); }
  catch (error) { fs.renameSync(failedPath, target); syncDirectory(path.dirname(target)); throw error; }
  return Object.freeze({ storePath: target, failedPath, ...readStore(target) });
}
module.exports = { SCHEMA_VERSION, createSnapshot, readSnapshot, readStore, restoreSnapshot, rollbackRestore };
