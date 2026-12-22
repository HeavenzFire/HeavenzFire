'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function digest(value) { return crypto.createHash('sha256').update(canonical(value)).digest('hex'); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }

function createReleaseRollback(options = {}) {
  for (const name of ['snapshot', 'restore', 'verify']) {
    if (typeof options[name] !== 'function') throw new TypeError('rollback_' + name + '_callback_required');
  }
  const snapshotPath = options.snapshotPath ? path.resolve(options.snapshotPath) : null;
  let knownGood = null;

  function persist(entry) {
    if (!snapshotPath) return;
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true, mode: 0o700 });
    const temporary = snapshotPath + '.tmp-' + crypto.randomUUID();
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(entry) + '\n', 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    try { fs.renameSync(temporary, snapshotPath); }
    catch (error) {
      try { fs.unlinkSync(temporary); } catch {}
      throw error;
    }
  }

  function loadKnownGood() {
    if (knownGood) return knownGood;
    if (!snapshotPath || !fs.existsSync(snapshotPath)) return null;
    let entry;
    try { entry = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')); }
    catch { throw new Error('rollback_snapshot_corrupt'); }
    if (!entry || entry.schema !== 'heavenzfire.dots.release-baseline.v1' ||
        typeof entry.label !== 'string' || !entry.state || typeof entry.state !== 'object' ||
        typeof entry.sha256 !== 'string' || digest(entry.state) !== entry.sha256) {
      throw new Error('rollback_snapshot_integrity_failure');
    }
    knownGood = Object.freeze({ ...entry, state: clone(entry.state) });
    return knownGood;
  }

  async function captureKnownGood(label = 'pre-release') {
    if (typeof label !== 'string' || !label.trim() || label.length > 100) throw new TypeError('rollback_label_invalid');
    const state = clone(await options.snapshot());
    const entry = {
      schema: 'heavenzfire.dots.release-baseline.v1',
      label,
      state,
      sha256: digest(state),
      capturedAt: new Date().toISOString()
    };
    persist(entry);
    knownGood = Object.freeze(entry);
    return Object.freeze({ label, sha256: entry.sha256, capturedAt: entry.capturedAt, persisted: Boolean(snapshotPath) });
  }

  async function rollback() {
    const baseline = loadKnownGood();
    if (!baseline) throw new Error('rollback_known_good_snapshot_missing');
    await options.restore(clone(baseline.state));
    const restored = clone(await options.snapshot());
    const verified = digest(restored) === baseline.sha256 && (await options.verify(clone(restored))) === true;
    if (!verified) throw new Error('rollback_verification_failed');
    return Object.freeze({ status: 'rolled_back', label: baseline.label, sha256: baseline.sha256, verified: true });
  }

  return Object.freeze({ captureKnownGood, rollback, hasKnownGood: () => Boolean(loadKnownGood()) });
}

module.exports = { createReleaseRollback, digest };
