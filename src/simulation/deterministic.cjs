'use strict';

const { createHash } = require('node:crypto');

function canonicalize(value, seen = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('State contains a non-finite number');
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  if (typeof value === 'undefined') return { $undefined: true };
  if (typeof value !== 'object') throw new TypeError(`Unsupported state value: ${typeof value}`);
  if (seen.has(value)) throw new TypeError('State contains a circular reference');
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key === 'symbol') || Object.keys(value).length !== value.length) throw new TypeError('State arrays must be dense and contain no custom properties');
    result = Array.from({ length: value.length }, (_, index) => {
      if (!Object.prototype.hasOwnProperty.call(value, index)) throw new TypeError(`State array contains a hole at index ${index}`);
      return canonicalize(value[index], seen);
    });
  }
  else if (value instanceof DataView) result = { $dataView: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') };
  else if (ArrayBuffer.isView(value)) result = { $typed: value.constructor.name, values: Array.from(value, item => canonicalize(item, seen)) };
  else if (value instanceof ArrayBuffer) result = { $buffer: Buffer.from(value).toString('base64') };
  else if (value instanceof Date) result = { $date: value.toISOString() };
  else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError(`Unsupported state object: ${value.constructor?.name || 'unknown'}`);
    const ownKeys = Reflect.ownKeys(value);
    const enumerableKeys = Object.keys(value);
    if (ownKeys.some(key => typeof key === 'symbol') || ownKeys.length !== enumerableKeys.length) throw new TypeError('State objects must contain only enumerable string keys');
    result = Object.create(null);
    for (const key of enumerableKeys.sort()) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || descriptor.get || descriptor.set) throw new TypeError(`State accessor is not supported: ${key}`);
      result[key] = canonicalize(descriptor.value, seen);
    }
  }
  seen.delete(value);
  return result;
}

function stableStringify(value) { return JSON.stringify(canonicalize(value)); }
function hashState(value) { return createHash('sha256').update(stableStringify(value)).digest('hex'); }

// xoshiro128**: compact, deterministic and independent of Math.random().
function seedWords(seed) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('Seed must be a safe integer');
  let x = seed >>> 0;
  const words = [];
  for (let i = 0; i < 4; i++) {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    words.push((z ^ (z >>> 15)) >>> 0);
  }
  if (words.every(word => word === 0)) words[0] = 1;
  return words;
}

function createRng(seed) {
  const s = seedWords(seed);
  const rotl = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;
  function nextUint32() {
    const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
    const t = (s[1] << 9) >>> 0;
    s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11);
    return result;
  }
  return Object.freeze({
    nextUint32,
    next: () => nextUint32() / 0x100000000,
    int: (min, max) => {
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) throw new RangeError('Invalid integer range');
      const span = max - min + 1;
      if (span > 0x100000000) throw new RangeError('Integer range exceeds 32-bit generator');
      const ceiling = Math.floor(0x100000000 / span) * span;
      let n; do { n = nextUint32(); } while (n >= ceiling);
      return min + (n % span);
    },
    bool: (p = 0.5) => { if (!(p >= 0 && p <= 1)) throw new RangeError('Probability must be in [0, 1]'); return nextUint32() / 0x100000000 < p; },
    pick: items => { if (!Array.isArray(items) || !items.length) throw new RangeError('Cannot pick from an empty array'); return items[Math.floor((nextUint32() / 0x100000000) * items.length)]; },
    snapshot: () => s.slice()
  });
}

function normalizeEvents(events) {
  if (!Array.isArray(events)) throw new TypeError('Replay events must be an array');
  return events.map((event, index) => {
    if (!event || !Number.isSafeInteger(event.tick) || event.tick < 0) throw new TypeError(`Event ${index} requires a non-negative integer tick`);
    if (typeof event.type !== 'string' || !event.type.trim()) throw new TypeError(`Event ${index} requires a type`);
    return { tick: event.tick, sequence: Number.isSafeInteger(event.sequence) ? event.sequence : index, type: event.type, payload: canonicalize(event.payload ?? null) };
  }).sort((a, b) => a.tick - b.tick || a.sequence - b.sequence);
}

module.exports = { canonicalize, stableStringify, hashState, createRng, normalizeEvents };
