'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runBounded } = require('./bounded-runner.cjs');

test('bounds active workers and preserves input order when completion order differs', async () => {
  let active = 0;
  let peak = 0;
  const results = await runBounded([0, 1, 2, 3, 4, 5], 2, async value => {
    active += 1;
    peak = Math.max(peak, active);
    try {
      await new Promise(resolve => setTimeout(resolve, (5 - value) * 2));
      return value * 10;
    } finally {
      active -= 1;
    }
  });
  assert.equal(peak, 2);
  assert.deepEqual(results, [0, 10, 20, 30, 40, 50]);
});

test('isolates one worker failure and continues remaining items', async () => {
  const results = await runBounded(['ok-a', 'bad', 'ok-b'], 2, async value => {
    if (value === 'bad') throw new Error('fixture_failure');
    return value.toUpperCase();
  });
  assert.deepEqual(results, [
    'OK-A',
    { state: 'failed', error: 'fixture_failure' },
    'OK-B'
  ]);
});

test('empty input returns an empty result without starting workers', async () => {
  let calls = 0;
  assert.deepEqual(await runBounded([], 4, async () => { calls += 1; }), []);
  assert.equal(calls, 0);
});

test('validates pool inputs before dispatch', async () => {
  await assert.rejects(() => runBounded({}, 1, async () => null), /items must be an array/);
  await assert.rejects(() => runBounded([], 0, async () => null), /limit must be an integer between 1 and 64/);
  await assert.rejects(() => runBounded([], 65, async () => null), /limit must be an integer between 1 and 64/);
  await assert.rejects(() => runBounded([], 1, null), /worker must be a function/);
  await assert.rejects(() => runBounded([], 1, async () => null, []), /options must be an object/);
});

test('observability callback errors cannot fail worker execution', async () => {
  const results = await runBounded([1, 2], 1, async value => value + 1, {
    onActiveChange() { throw new Error('observer_failure'); }
  });
  assert.deepEqual(results, [2, 3]);
});
