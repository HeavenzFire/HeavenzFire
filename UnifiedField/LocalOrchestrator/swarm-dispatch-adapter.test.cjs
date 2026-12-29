'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSwarmDispatchAdapter } = require('./swarm-dispatch-adapter.cjs');

const providers = [
  { id: 'remote', mode: 'online', endpoint: 'https://remote.example/v1', healthy: true, latencyMs: 5, active: 0, capacity: 4 },
  { id: 'local-a', mode: 'offline', endpoint: 'http://127.0.0.1:11434', healthy: true, latencyMs: 30, active: 1, capacity: 4 },
  { id: 'local-b', mode: 'offline', endpoint: 'http://127.0.0.1:11435', healthy: true, latencyMs: 20, active: 0, capacity: 2 }
];
const task = { sensitivity: 'public', externalDataAllowed: true };

test('dispatch adapter preserves negotiated offline-first route order', async () => {
  const calls = [];
  const adapter = createSwarmDispatchAdapter({
    providers,
    policy: { allowOnline: true, humanApproved: true },
    invoke: async provider => { calls.push(provider.id); return { ok: true, value: 'done' }; }
  });
  const result = await adapter.dispatch({ task });
  assert.equal(result.ok, true);
  assert.equal(result.route, 'local-b');
  assert.deepEqual(calls, ['local-b']);
});

test('online route is never considered without explicit policy and human approval', async () => {
  const adapter = createSwarmDispatchAdapter({
    providers: [providers[0]],
    invoke: async () => { throw new Error('must_not_dispatch'); }
  });
  const result = await adapter.dispatch({ task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NO_ELIGIBLE_ROUTE');
});

test('side-effecting multi-route dispatch requires an idempotency key', async () => {
  let calls = 0;
  const adapter = createSwarmDispatchAdapter({
    providers: providers.slice(1),
    invoke: async () => { calls++; return { ok: true }; }
  });
  const result = await adapter.dispatch({ task, sideEffecting: true });
  assert.equal(result.code, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(calls, 0);
});

test('retryable failure advances with the same idempotency key', async () => {
  const calls = [];
  const adapter = createSwarmDispatchAdapter({
    providers: providers.slice(1),
    maxAttempts: 2,
    invoke: async (provider, context) => {
      calls.push([provider.id, context.idempotencyKey]);
      if (provider.id === 'local-b') throw Object.assign(new Error('temporary'), { retryable: true });
      return { ok: true, value: 'accepted' };
    }
  });
  const result = await adapter.dispatch({ task, sideEffecting: true, idempotencyKey: 'task-123' });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [['local-b', 'task-123'], ['local-a', 'task-123']]);
});

test('non-retryable failure abstains without invoking another route', async () => {
  const calls = [];
  const adapter = createSwarmDispatchAdapter({
    providers: providers.slice(1),
    invoke: async provider => {
      calls.push(provider.id);
      throw new Error('policy_denied');
    }
  });
  const result = await adapter.dispatch({ task });
  assert.equal(result.ok, false);
  assert.deepEqual(calls, ['local-b']);
});

test('retryable failures open a provider circuit and route around it', async () => {
  const calls = [];
  const adapter = createSwarmDispatchAdapter({
    providers: providers.slice(1),
    breakerOptions: { failureThreshold: 2, cooldownMs: 1000, now: () => 100 },
    invoke: async provider => {
      calls.push(provider.id);
      if (provider.id === 'local-b') throw Object.assign(new Error('temporary'), { retryable: true });
      return { ok: true };
    }
  });
  await adapter.dispatch({ task });
  await adapter.dispatch({ task });
  assert.equal(adapter.health()['local-b'].state, 'OPEN');
  calls.length = 0;
  const result = await adapter.dispatch({ task });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['local-a']);
});

test('half-open circuit permits one recovery probe and closes after success', async () => {
  let now = 100;
  const calls = [];
  const adapter = createSwarmDispatchAdapter({
    providers: [providers[2]],
    breakerOptions: { failureThreshold: 1, cooldownMs: 10, now: () => now },
    invoke: async (provider, context) => {
      calls.push([provider.id, context.circuitProbe]);
      if (calls.length === 1) throw Object.assign(new Error('temporary'), { retryable: true });
      return { ok: true };
    }
  });
  await adapter.dispatch({ task });
  assert.equal(adapter.health()['local-b'].state, 'OPEN');
  now += 11;
  const result = await adapter.dispatch({ task });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [['local-b', false], ['local-b', true]]);
  assert.equal(adapter.health()['local-b'].state, 'CLOSED');
});

test('duplicate provider identifiers are rejected before dispatch', () => {
  assert.throws(() => createSwarmDispatchAdapter({
    providers: [{ id: 'same' }, { id: 'same' }],
    invoke: async () => ({ ok: true })
  }), /provider_ids_must_be_unique/);
});


test('a skipped concurrent half-open dispatch cannot release the active recovery probe', async () => {
  let now = 100;
  let rejectProbe;
  let entered;
  const probeEntered = new Promise(resolve => { entered = resolve; });
  const pendingProbe = new Promise((resolve, reject) => { rejectProbe = reject; });
  const adapter = createSwarmDispatchAdapter({
    providers: [providers[2]],
    breakerOptions: { failureThreshold: 1, cooldownMs: 10, now: () => now },
    invoke: async () => {
      if (now === 100) throw Object.assign(new Error('initial failure'), { retryable: true });
      entered();
      return pendingProbe;
    }
  });
  await adapter.dispatch({ task });
  now += 11;
  const activeProbe = adapter.dispatch({ task });
  await probeEntered;
  const skipped = await adapter.dispatch({ task });
  assert.equal(skipped.ok, false);
  assert.equal(adapter.health()['local-b'].probeInFlight, true);
  const stillSkipped = await adapter.dispatch({ task });
  assert.equal(stillSkipped.ok, false);
  assert.equal(adapter.health()['local-b'].probeInFlight, true);
  rejectProbe(Object.assign(new Error('probe failed'), { retryable: true }));
  await activeProbe;
  assert.equal(adapter.health()['local-b'].state, 'OPEN');
  assert.equal(adapter.health()['local-b'].probeInFlight, false);
});

test('late success from a pre-open dispatch cannot close a newer open circuit', async () => {
  let resolveSlow;
  let slowEntered;
  const entered = new Promise(resolve => { slowEntered = resolve; });
  const slow = new Promise(resolve => { resolveSlow = resolve; });
  let calls = 0;
  const adapter = createSwarmDispatchAdapter({
    providers: [providers[2]],
    breakerOptions: { failureThreshold: 1, cooldownMs: 1000, now: () => 100 },
    invoke: async () => {
      calls++;
      if (calls === 1) { slowEntered(); return slow; }
      if (calls === 2) throw Object.assign(new Error('concurrent failure'), { retryable: true });
      throw new Error('unexpected_dispatch');
    }
  });
  const earlier = adapter.dispatch({ task });
  await entered;
  const failing = adapter.dispatch({ task });
  await failing;
  assert.equal(adapter.health()['local-b'].state, 'OPEN');
  resolveSlow({ ok: true, value: 'late-success' });
  await earlier;
  assert.equal(adapter.health()['local-b'].state, 'OPEN');
  const blocked = await adapter.dispatch({ task });
  assert.equal(blocked.code, 'NO_ELIGIBLE_ROUTE');
  assert.equal(calls, 2);
});


test('late pre-open failure cannot re-open a circuit after a successful half-open recovery', async () => {
  let now = 100;
  let rejectSlow;
  let slowEntered;
  const entered = new Promise(resolve => { slowEntered = resolve; });
  const slow = new Promise((resolve, reject) => { rejectSlow = reject; });
  let calls = 0;
  const adapter = createSwarmDispatchAdapter({
    providers: [providers[2]],
    breakerOptions: { failureThreshold: 1, cooldownMs: 10, now: () => now },
    invoke: async () => {
      calls++;
      if (calls === 1) { slowEntered(); return slow; }
      if (calls === 2) throw Object.assign(new Error('concurrent failure'), { retryable: true });
      return { ok: true, value: 'recovered' };
    }
  });

  const earlier = adapter.dispatch({ task });
  await entered;
  await adapter.dispatch({ task });
  assert.equal(adapter.health()['local-b'].state, 'OPEN');

  now += 11;
  const recovered = await adapter.dispatch({ task });
  assert.equal(recovered.ok, true);
  assert.equal(adapter.health()['local-b'].state, 'CLOSED');

  rejectSlow(Object.assign(new Error('late stale failure'), { retryable: true }));
  const earlierResult = await earlier;
  assert.equal(earlierResult.ok, false);
  assert.equal(adapter.health()['local-b'].state, 'CLOSED');
  assert.equal(adapter.health()['local-b'].failures, 0);

  const next = await adapter.dispatch({ task });
  assert.equal(next.ok, true);
  assert.equal(calls, 4);
});
