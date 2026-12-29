'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { executeWithFailoverGuarded } = require('./swarm-advance-safe-failover.cjs');

test('guarded failover rejects accessor-backed configuration before invocation', async () => {
  let calls = 0;
  const input = { routes: [{ id: 'primary' }], invoke: async () => { calls++; return { ok: true }; } };
  Object.defineProperty(input, 'maxAttempts', { get() { throw new Error('hostile config'); } });
  assert.deepEqual(await executeWithFailoverGuarded(input),
    { ok: false, code: 'FAILOVER_INPUT_INVALID', attempts: [] });
  assert.equal(calls, 0);
});

test('guarded failover contains hostile route collection traps before invocation', async () => {
  let calls = 0;
  const routes = new Proxy([{ id: 'primary' }], {
    getOwnPropertyDescriptor(target, key) {
      if (key === '0') throw new Error('hostile route collection');
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  const result = await executeWithFailoverGuarded({ routes, invoke: async () => { calls++; return { ok: true }; } });
  assert.deepEqual(result, { ok: false, code: 'FAILOVER_ROUTES_INVALID', attempts: [] });
  assert.equal(calls, 0);
});

test('guarded failover rejects accessor-backed route identity before invocation', async () => {
  let calls = 0;
  const route = {};
  Object.defineProperty(route, 'id', { enumerable: true, get() { throw new Error('hostile route id'); } });
  const result = await executeWithFailoverGuarded({ routes: [route], invoke: async () => { calls++; return { ok: true }; } });
  assert.deepEqual(result, { ok: false, code: 'FAILOVER_ROUTES_INVALID', attempts: [] });
  assert.equal(calls, 0);
});

test('guarded failover passes immutable route snapshots to callbacks', async () => {
  let received;
  const result = await executeWithFailoverGuarded({
    routes: [{ id: 'primary', endpoint: 'untrusted' }],
    invoke: async route => {
      received = route;
      assert.equal(Object.isFrozen(route), true);
      assert.equal(route.endpoint, undefined);
      return { ok: true };
    }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(received, { id: 'primary' });
});

test('throwing retry policy fails closed without advancing to fallback', async () => {
  const seen = [];
  const result = await executeWithFailoverGuarded({
    routes: [{ id: 'primary' }, { id: 'fallback' }],
    invoke: async route => { seen.push(route.id); throw new Error('retry candidate'); },
    isRetryable: () => { throw new Error('hostile retry policy'); }
  });
  assert.equal(result.ok, false);
  assert.deepEqual(seen, ['primary']);
});

test('hostile error metadata cannot escape the guarded boundary', async () => {
  let calls = 0;
  const error = {};
  Object.defineProperty(error, 'message', { get() { throw new Error('hostile message'); } });
  const result = await executeWithFailoverGuarded({
    routes: [{ id: 'primary' }],
    invoke: async () => { calls++; throw error; }
  });
  assert.deepEqual(result, { ok: false, code: 'FAILOVER_EXECUTION_INVALID', attempts: [] });
  assert.equal(calls, 1);
});

test('guarded failover preserves stable idempotency keys for side effects', async () => {
  const seen = [];
  const result = await executeWithFailoverGuarded({
    routes: [{ id: 'primary' }, { id: 'fallback' }],
    sideEffecting: true,
    idempotencyKey: 'hf-swarm-guard-001',
    invoke: async (route, context) => {
      seen.push([route.id, context.idempotencyKey]);
      if (route.id === 'primary') throw Object.assign(new Error('retry'), { retryable: true });
      return { ok: true };
    }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, [
    ['primary', 'hf-swarm-guard-001'],
    ['fallback', 'hf-swarm-guard-001']
  ]);
});

test('guarded failover rejects hostile proxy configuration without throwing', async () => {
  const input = new Proxy({}, { ownKeys() { throw new Error('hostile config proxy'); } });
  assert.deepEqual(await executeWithFailoverGuarded(input),
    { ok: false, code: 'FAILOVER_INPUT_INVALID', attempts: [] });
});
