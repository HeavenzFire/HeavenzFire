'use strict';
const crypto = require('node:crypto');
function canonicalize(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non-finite numbers are not canonical JSON');
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError('cyclic values are not supported');
    seen.add(value); const out = value.map(v => canonicalize(v, seen)); seen.delete(value); return out;
  }
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new TypeError('only plain objects and arrays are supported');
  if (seen.has(value)) throw new TypeError('cyclic values are not supported');
  seen.add(value); const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) throw new TypeError('undefined values are not supported');
    out[key] = canonicalize(value[key], seen);
  }
  seen.delete(value); return out;
}
function canonicalJson(value) { return JSON.stringify(canonicalize(value)); }
function sha256(value) {
  const input = typeof value === 'string' ? value :
    (Buffer.isBuffer(value) || value instanceof Uint8Array) ? value : canonicalJson(value);
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value); for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
module.exports = { canonicalize, canonicalJson, sha256, deepFreeze };
