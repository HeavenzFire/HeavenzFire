'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { measureRelayRoundTrip, DEC_22_REPORTED_BASELINE_MS } = require('./latency-harness.cjs');

test('measures injected relay round trips and computes nearest-rank p50 and p95', async () => {
  let now = 0;
  const durations = [10, 20, 30, 40, 50];
  const result = await measureRelayRoundTrip({
    samples: durations.length,
    clock: () => now,
    exchange: async ({ sequence }) => { now += durations[sequence - 1]; }
  });
  assert.deepEqual(result.rttsMs, durations);
  assert.equal(result.p50Ms, 30);
  assert.equal(result.p95Ms, 50);
  assert.equal(result.samples, 5);
});

test('compares measured p50 and p95 against the reported December 22 baseline', async () => {
  let now = 0;
  const result = await measureRelayRoundTrip({
    samples: 2,
    clock: () => now,
    exchange: async ({ sequence }) => { now += sequence * 1000; }
  });
  assert.equal(result.baselineMs, 36828);
  assert.equal(result.baselineMs, DEC_22_REPORTED_BASELINE_MS);
  assert.equal(result.p50DeltaFromBaselineMs, -34828);
  assert.equal(result.p95DeltaFromBaselineMs, -33828);
  assert.match(result.baselineProvenance, /owner-reported/);
});

test('rejects missing transport and invalid sample bounds', async () => {
  await assert.rejects(() => measureRelayRoundTrip(), /exchange must be an injected/);
  await assert.rejects(() => measureRelayRoundTrip({ exchange: async () => {}, samples: 0 }), /samples must be/);
  await assert.rejects(() => measureRelayRoundTrip({ exchange: async () => {}, samples: 1001 }), /samples must be/);
});

test('propagates relay errors instead of reporting fabricated samples', async () => {
  await assert.rejects(() => measureRelayRoundTrip({ samples: 2, exchange: async () => { throw new Error('relay unavailable'); } }), /relay unavailable/);
});

test('rejects a regressing measurement clock', async () => {
  let calls = 0;
  const clock = () => (++calls === 1 ? 20 : 10);
  await assert.rejects(() => measureRelayRoundTrip({ samples: 1, clock, exchange: async () => {} }), /clock_regressed_or_invalid/);
});
