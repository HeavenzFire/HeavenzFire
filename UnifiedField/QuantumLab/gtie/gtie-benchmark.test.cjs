'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRng, shuffled, summarize } = require('./gtie-benchmark.cjs');

test('benchmark randomization is reproducible for a fixed seed', () => {
  const first = shuffled([1, 2, 3, 4, 5, 6], createRng(12345));
  const second = shuffled([1, 2, 3, 4, 5, 6], createRng(12345));
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, [1, 2, 3, 4, 5, 6]);
});
test('benchmark summary reports median and nearest-rank p95', () => {
  assert.deepEqual(summarize([4, 1, 3, 2]), {
    samples: 4, meanMs: 2.5, medianMs: 2.5, p95Ms: 4, minMs: 1, maxMs: 4
  });
  assert.throws(() => summarize([]), /summary_requires_finite_values/);
});
