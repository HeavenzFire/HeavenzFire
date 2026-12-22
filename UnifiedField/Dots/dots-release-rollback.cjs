'use strict';

const crypto = require('node:crypto');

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
  let knownGood = null;
  async function captureKnownGood(label = 'pre-release') {
    if (typeof label !== 'string' || !label.trim() || label.length > 100) throw new TypeError('rollback_label_invalid');
    const state = clone(await options.snapshot());
    const sha256 = digest(state);
    knownGood = Object.freeze({ label, state, sha256, capturedAt: new Date().toISOString() });
    return Object.freeze({ label, sha256, capturedAt: knownGood.capturedAt });
  }
  async function rollback() {
    if (!knownGood) throw new Error('rollback_known_good_snapshot_missing');
    await options.restore(clone(knownGood.state));
    const restored = clone(await options.snapshot());
    const verified = digest(restored) === knownGood.sha256 && (await options.verify(clone(restored))) === true;
    if (!verified) throw new Error('rollback_verification_failed');
    return Object.freeze({ status: 'rolled_back', label: knownGood.label, sha256: knownGood.sha256, verified: true });
  }
  return Object.freeze({ captureKnownGood, rollback, hasKnownGood: () => Boolean(knownGood) });
}

module.exports = { createReleaseRollback, digest };
