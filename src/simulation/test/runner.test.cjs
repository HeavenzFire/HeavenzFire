'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { executeRun, replay, detectFlakes } = require('../runner.cjs');

function makeAdapter() {
  return {
    dispatched: [],
    async create({ seed }) { return { seed, position: 0, events: [] }; },
    async dispatch(world, event) { this.dispatched.push(event.type); world.events.push(event.type); if (event.type === 'impulse') world.position += event.payload.amount; },
    async step(world, { dt, rng }) { world.position += rng.next() * dt; },
    async snapshot(world) { return { position: world.position, events: world.events.slice() }; },
    async dispose() {}
  };
}

test('headless run applies events and emits deterministic checkpoints', async () => {
  const adapter = makeAdapter();
  const result = await executeRun({ adapter, seed: 35, ticks: 20, events: [{ tick: 3, type: 'impulse', payload: { amount: 4 } }] });
  assert.equal(result.status, 'passed');
  assert.equal(result.eventsApplied, 1);
  assert.deepEqual(adapter.dispatched, ['impulse']);
  assert.equal(result.checkpoints.length, 20);
  assert.match(result.finalHash, /^[a-f0-9]{64}$/);
});

test('replay agrees at every checkpoint for a fixed seed', async () => {
  const result = await replay({ adapter: makeAdapter(), seed: 35, ticks: 40 });
  assert.equal(result.deterministic, true);
  assert.equal(result.divergence, null);
  assert.equal(result.first.finalHash, result.second.finalHash);
});

test('repeat-run flake detector catches nondeterministic adapter state', async () => {
  let calls = 0;
  const adapter = {
    async create() { return { value: 0 }; },
    async step(world) { world.value = ++calls; },
    async snapshot(world) { return { value: world.value }; }
  };
  const result = await detectFlakes({ adapter, seed: 1, ticks: 1, repetitions: 3 });
  assert.equal(result.flaky, true);
  assert.equal(result.uniqueFinalStates, 3);
});

test('run rejects events outside the requested tick interval before execution', async () => {
  await assert.rejects(executeRun({ adapter: makeAdapter(), seed: 1, ticks: 2, events: [{ tick: 2, type: 'late' }] }), /must be less than requested ticks/);
});

test('visual comparison advances the headless scene to the requested tick', async () => {
  const { compareVisual } = require('../runner.cjs');
  const adapter = {
    async create() { return { value: 0 }; },
    async step(world) { world.value++; },
    async snapshot(world) { return { value: world.value }; },
    async captureScreenshot(world) { return { width: 1, height: 1, data: Buffer.from([world.value, 0, 0, 255]) }; }
  };
  const result = await compareVisual(adapter, { width: 1, height: 1, data: Buffer.from([5, 0, 0, 255]) }, { tick: 4 });
  assert.equal(result.equal, true);
});

test('flake detector catches transient divergence even when final state converges', async () => {
  let run = 0;
  const adapter = {
    async create() { run++; return { value: 0, run }; },
    async step(world, { tick }) { world.value = tick === 0 && world.run === 2 ? 9 : tick + 1; },
    async snapshot(world) { return { value: world.value }; }
  };
  const result = await detectFlakes({ adapter, seed: 1, ticks: 3, repetitions: 3 });
  assert.equal(result.uniqueFinalStates, 1);
  assert.equal(result.uniqueTraces, 2);
  assert.equal(result.flaky, true);
  assert.equal(result.firstDivergence.tick, 0);
});

test('flake detector distinguishes a stable failure from an intermittent failure', async () => {
  const adapter = {
    async create() { return {}; },
    async step() { throw new Error('stable invariant violation'); },
    async snapshot() { return {}; }
  };
  const result = await detectFlakes({ adapter, seed: 5, ticks: 3, repetitions: 3 });
  assert.equal(result.failures, 3);
  assert.equal(result.consistentFailure, true);
  assert.equal(result.flaky, false);
});
