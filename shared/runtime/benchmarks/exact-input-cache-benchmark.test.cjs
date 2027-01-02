
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createExactInputCache, benchmark } = require('./exact-input-cache-benchmark.cjs');

test('cache requires exact input and policy digest and preserves provenance', () => {
  const c = createExactInputCache({ maxEntries: 2, maxBytes: 1024 });
  const p = 'a'.repeat(64);
  assert.equal(c.get('prompt', p), null);
  c.set('prompt', p, 'answer', 'sha256:source-evidence');
  assert.equal(c.get('prompt', p).value, 'answer');
  assert.equal(c.get('prompt ', p), null);
  assert.equal(c.get('prompt', 'b'.repeat(64)), null);
  assert.equal(c.get('prompt', p).provenance, 'sha256:source-evidence');
});

test('cache is bounded by entry count and bytes', () => {
  const c = createExactInputCache({ maxEntries: 1, maxBytes: 100 });
  const p = 'a'.repeat(64);
  c.set('one', p, 'first', 'evidence');
  c.set('two', p, 'second', 'evidence');
  assert.equal(c.stats().entries, 1);
  assert.equal(c.get('one', p), null);
  assert.equal(c.get('two', p).value, 'second');
  assert.equal(c.set('large', p, 'z'.repeat(200), 'evidence').stored, false);
});

test('synthetic cache benchmark reports repeatable workload metadata', async () => {
  const result = await benchmark({ tasks: 100, payloadBytes: 64, rounds: 3 });
  assert.equal(result.tasksPerRound, 100);
  assert.equal(result.uniqueInputs, 100);
  assert.ok(result.medianMs >= 0);
  assert.ok(result.p95Ms >= result.medianMs);
});
