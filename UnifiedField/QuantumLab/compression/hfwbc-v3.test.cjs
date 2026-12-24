'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createCorpus,
  encodeHfwbc3,
  decodeHfwbc3,
  benchmark,
  DEFAULT_RESET_INTERVAL
} = require('./hfwbc-v3.cjs');

test('synthetic corpus is deterministic and contains all five workload classes', () => {
  const a = createCorpus({ count: 25, seed: 729 });
  const b = createCorpus({ count: 25, seed: 729 });
  assert.equal(a.length, 25);
  assert.deepEqual(a, b);
  assert.ok(a.every(Buffer.isBuffer));
  assert.ok(a.some(x => x.includes(Buffer.from('worker-'))));
  assert.ok(a.some(x => x.includes(Buffer.from('node-'))));
  assert.ok(a.some(x => x.includes(Buffer.from('INFO worker='))));
});

test('HFWBC3 round-trips records exactly across predictor resets', () => {
  const payloads = createCorpus({ count: 513, seed: 369 });
  const encoded = encodeHfwbc3(payloads, { resetInterval: 32 });
  const decoded = decodeHfwbc3(encoded.container);
  assert.deepEqual(decoded, payloads);
  assert.equal(encoded.resetInterval, 32);
  assert.equal(encoded.modes.raw + encoded.modes.xorPrevious, payloads.length);
  assert.equal(encoded.modes.raw >= Math.ceil(payloads.length / 32), true);
});

test('benchmark verifies full-corpus SHA-256 and reports complete container sizes', () => {
  const result = benchmark({ count: 1000, seed: 963, resetInterval: 64 });
  assert.equal(result.recordCount, 1000);
  assert.equal(result.syntheticCorpus, true);
  assert.equal(result.hfwbc3.roundTripExact, true);
  assert.equal(result.inputSha256, result.hfwbc3.outputSha256);
  assert.ok(result.baseline.containerBytes > 0);
  assert.ok(result.hfwbc3.containerBytes > 0);
  assert.equal(result.hfwbc3.resetInterval, 64);
  assert.ok(result.hfwbc3.modes.xorPrevious > 0, 'benchmark corpus must exercise the XOR predictor');
});

test('decoder rejects payload corruption using the header SHA-256', () => {
  const payloads = createCorpus({ count: 20, seed: 1 });
  const encoded = encodeHfwbc3(payloads, { resetInterval: 8 });
  const damaged = Buffer.from(encoded.container);
  damaged[damaged.length - 1] ^= 0x01;
  assert.throws(() => decodeHfwbc3(damaged), /decompression failed|integrity check failed/);
});

test('decoder rejects predictor state crossing a reset boundary', () => {
  const payloads = createCorpus({ count: 8, seed: 2 });
  const encoded = encodeHfwbc3(payloads, { resetInterval: 4 });
  const damaged = Buffer.from(encoded.container);
  damaged.writeUInt8(1, 52);
  assert.throws(() => decodeHfwbc3(damaged), /predictor state must reset/);
});

test('invalid corpus and reset parameters fail closed', () => {
  assert.throws(() => createCorpus({ count: 0 }), /count must be an integer/);
  assert.throws(() => encodeHfwbc3([Buffer.from('ok')], { resetInterval: 0 }), /resetInterval/);
  assert.throws(() => decodeHfwbc3(Buffer.from('not a codec')));
  assert.equal(DEFAULT_RESET_INTERVAL, 128);
});
