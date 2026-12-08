'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTaskerQueueInvoker, validateLoopbackBaseUrl } = require('./tasker-queue-invoke.cjs');

function response(status, value) {
  return { ok: status >= 200 && status < 300, status, json: async () => value };
}

test('Tasker queue URL is restricted to loopback HTTP', () => {
  assert.equal(validateLoopbackBaseUrl('http://127.0.0.1:18811').hostname, '127.0.0.1');
  assert.throws(() => validateLoopbackBaseUrl('https://example.com'), /loopback/);
  assert.throws(() => validateLoopbackBaseUrl('http://example.com'), /loopback/);
  assert.throws(() => validateLoopbackBaseUrl('http://user:pass@127.0.0.1:18811'), /loopback/);
});

test('enqueues role, polls durable receipt, and returns explicitly unverified output', async () => {
  const calls = [];
  let polls = 0;
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (init.method === 'POST') {
      return response(201, { task: { id: '123e4567-e89b-12d3-a456-426614174000' } });
    }
    polls += 1;
    return response(200, {
      tasks: [{
        id: '123e4567-e89b-12d3-a456-426614174000',
        state: 'completed',
        result: {
          response: 'Architectural boundary proposal.',
          modelOutputUnverified: true,
          model: 'heavenzfire-qwen-0.5b',
          finishReason: 'stop',
          durationMs: 12
        }
      }]
    });
  };
  const queue = createTaskerQueueInvoker({
    token: 't'.repeat(48),
    fetch,
    pollIntervalMs: 50,
    sleep: async () => {}
  });
  const result = await queue.invoke({
    roleId: 'architect',
    prompt: 'Define component boundaries.'
  });
  assert.equal(result.response, 'Architectural boundary proposal.');
  assert.equal(result.modelOutputUnverified, true);
  assert.equal(result.queueTaskId, '123e4567-e89b-12d3-a456-426614174000');
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0].init.body).type, 'text');
  assert.equal(JSON.parse(calls[0].init.body).payload.roleId, 'architect');
  assert.equal(polls, 1);
  assert.ok(calls.every(call => call.init.headers.authorization === 'Bearer ' + 't'.repeat(48)));
});

test('fails closed when completed result lacks unverified-output marker', async () => {
  const fetch = async (url, init) => init.method === 'POST'
    ? response(201, { task: { id: '123e4567-e89b-12d3-a456-426614174000' } })
    : response(200, {
      tasks: [{
        id: '123e4567-e89b-12d3-a456-426614174000',
        state: 'completed',
        result: { response: 'unmarked output' }
      }]
    });
  const queue = createTaskerQueueInvoker({
    token: 't'.repeat(48), fetch, sleep: async () => {}
  });
  await assert.rejects(queue.invoke({
    roleId: 'architect', prompt: 'Test trust marker.'
  }), /modelOutputUnverified/);
});

test('failed queue task never becomes successful role output', async () => {
  const fetch = async (url, init) => init.method === 'POST'
    ? response(201, { task: { id: '123e4567-e89b-12d3-a456-426614174000' } })
    : response(200, {
      tasks: [{
        id: '123e4567-e89b-12d3-a456-426614174000',
        state: 'failed',
        lastError: 'backend_unavailable'
      }]
    });
  const queue = createTaskerQueueInvoker({
    token: 't'.repeat(48), fetch, sleep: async () => {}
  });
  await assert.rejects(queue.invoke({
    roleId: 'architect', prompt: 'Test failure propagation.'
  }), /Tasker task failed/);
});

test('rejects oversized prompts and malformed role IDs before submission', async () => {
  let calls = 0;
  const queue = createTaskerQueueInvoker({
    token: 't'.repeat(48),
    fetch: async () => { calls += 1; return response(500, {}); }
  });
  await assert.rejects(queue.invoke({
    roleId: 'architect', prompt: 'x'.repeat(4001)
  }), /1..4000/);
  await assert.rejects(queue.invoke({ roleId: 'bad_role', prompt: 'valid' }), /roleId/);
  assert.equal(calls, 0);
});
