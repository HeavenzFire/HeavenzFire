'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRng, hashState, stableStringify, normalizeEvents } = require('../deterministic.cjs');

test('canonical state hashing ignores object insertion order', () => {
  assert.equal(hashState({ z: 1, a: { y: 2, x: 3 } }), hashState({ a: { x: 3, y: 2 }, z: 1 }));
});

test('canonical state rejects cycles and non-finite values', () => {
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => stableStringify(cycle), /circular/);
  assert.throws(() => hashState({ position: NaN }), /non-finite/);
});

test('seeded RNG is repeatable and range-safe', () => {
  const a = createRng(35), b = createRng(35);
  assert.deepEqual(Array.from({ length: 64 }, () => a.nextUint32()), Array.from({ length: 64 }, () => b.nextUint32()));
  const c = createRng(35);
  for (let i = 0; i < 500; i++) assert.ok(c.int(-4, 9) >= -4 && c.snapshot().length === 4);
  assert.throws(() => createRng(1).int(2, 1), /range/);
  assert.throws(() => createRng(1.5), /safe integer/);
});

test('event ordering is stable by tick then sequence', () => {
  assert.deepEqual(normalizeEvents([{ tick: 2, type: 'b' }, { tick: 1, sequence: 9, type: 'z' }, { tick: 1, sequence: 2, type: 'a' }]).map(x => x.type), ['a', 'z', 'b']);
  assert.throws(() => normalizeEvents([{ tick: -1, type: 'bad' }]), /tick/);
});

test('canonical state rejects opaque containers and accessors', () => {
  assert.throws(() => hashState({ values: new Map([['x', 1]]) }), /Unsupported state object/);
  assert.throws(() => hashState(Object.defineProperty({}, 'unstable', { enumerable: true, get() { return 1; } })), /accessor/);
});

test('canonical state rejects sparse arrays and symbol keys', () => {
  const sparse = []; sparse.length = 2; sparse[1] = 'present';
  assert.throws(() => hashState(sparse), /dense/);
  const symbolKeyed = { visible: 1 }; symbolKeyed[Symbol('hidden')] = 2;
  assert.throws(() => hashState(symbolKeyed), /enumerable string keys/);
});

test('canonical state safely hashes an own __proto__ key without prototype mutation', () => {
  const state = JSON.parse('{"__proto__":{"polluted":true},"x":1}');
  const encoded = stableStringify(state);
  assert.match(encoded, /__proto__/);
  assert.equal(Object.prototype.polluted, undefined);
});
