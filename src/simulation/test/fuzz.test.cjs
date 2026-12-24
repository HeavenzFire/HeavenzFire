'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFuzz } = require('../fuzz.cjs');

const adapter = {
  async create() { return { count: 0 }; },
  async step(world, input) { world.count += input.delta; },
  async snapshot(world) { return { count: world.count }; }
};

test('seeded fuzz scenarios reproduce and satisfy supplied invariants', async () => {
  const options = {
    adapter, seed: 3501, scenarios: 12, stepsPerScenario: 50,
    generateInput: rng => ({ delta: rng.int(0, 2) }),
    invariants: [{ name: 'monotonic-count', check: state => state.count >= 0 }]
  };
  const a = await runFuzz(options), b = await runFuzz(options);
  assert.equal(a.failed, 0);
  assert.deepEqual(a.results.map(x => x.seed), b.results.map(x => x.seed));
  assert.deepEqual(a.results.map(x => x.finalHash), b.results.map(x => x.finalHash));
});

test('fuzz failure returns a reproducible scenario seed and invariant', async () => {
  const result = await runFuzz({
    adapter, seed: 7, scenarios: 3, stepsPerScenario: 5,
    generateInput: () => ({ delta: 1 }),
    invariants: [{ name: 'must-remain-zero', check: state => state.count === 0 || 'count escaped zero' }],
    stopOnFailure: true
  });
  assert.equal(result.failed, 1);
  assert.equal(result.failures[0].seed, result.results[0].seed);
  assert.equal(result.failures[0].invariant, 'must-remain-zero');
  assert.equal(result.failures[0].tick, 0);
});

test('fuzz harness records adapter initialization failures with their seed', async () => {
  const broken = { async create() { throw new Error('scene boot failed'); }, async step() {}, async snapshot() {} };
  const result = await runFuzz({ adapter: broken, seed: 77, scenarios: 2, stepsPerScenario: 4, generateInput: () => null, stopOnFailure: true });
  assert.equal(result.failed, 1);
  assert.equal(result.failures[0].tick, -1);
  assert.equal(result.failures[0].message, 'scene boot failed');
});
