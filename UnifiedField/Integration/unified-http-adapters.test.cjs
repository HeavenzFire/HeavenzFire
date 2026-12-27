'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loopbackOrigin, createHttpAdapters } = require('./unified-http-adapters.cjs');

test('HTTP adapters reject non-loopback endpoints', () => {
  assert.throws(() => loopbackOrigin('https://example.com', 'dots_url'), /must_be_loopback_http/);
  assert.throws(() => loopbackOrigin('http://127.0.0.1:18799/path?token=x', 'dots_url'), /must_be_loopback_http/);
  assert.equal(loopbackOrigin('http://127.0.0.1:18799', 'dots_url'), 'http://127.0.0.1:18799');
});

test('HTTP adapters require independent Dots and Orchestrator bearer credentials', () => {
  assert.throws(() => createHttpAdapters({ dotsToken: 'x'.repeat(40), orchestratorToken: '' }), /orchestrator_api_token_unavailable/);
  assert.throws(() => createHttpAdapters({ dotsToken: '', orchestratorToken: 'y'.repeat(40) }), /dots_api_token_unavailable/);
});

test('HTTP adapters bind Dots, Orchestrator and read-only GitHub evidence', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url: String(url), method: options.method, authorization: options.headers.authorization });
    let payload = {};
    if (String(url).endsWith('/v1/tasks')) payload = { tasks: [{ id: 'dots-a' }] };
    else if (String(url).endsWith('/api/tasks')) payload = { tasks: [{ id: 'orch-a', state: 'approved' }] };
    else if (String(url).endsWith('/api/tasks/orch-a/run')) payload = { task: { id: 'orch-a', state: 'completed' } };
    else if (String(url).endsWith('/v1/leases/claim')) payload = { task: { id: 'dots-a' } };
    else if (String(url).endsWith('/v1/leases/heartbeat')) payload = { task: { id: 'dots-a', status: 'leased', workerId: 'worker-a', leaseGeneration: 1 } };
    return { ok: true, status: 200, json: async () => payload };
  };
  const adapters = createHttpAdapters({
    dotsToken: 'd'.repeat(40), orchestratorToken: 'o'.repeat(40), fetchImpl: fakeFetch,
    githubGetCommit: async sha => ({ repository: 'HeavenzFire/HeavenzFire', sha, exists: true })
  });
  assert.equal((await adapters.dots.listTasks())[0].id, 'dots-a');
  assert.equal((await adapters.dots.heartbeatTask('dots-a', 'worker-a', 1, 60000)).leaseGeneration, 1);
  assert.equal((await adapters.orchestrator.getTask('orch-a')).state, 'approved');
  assert.equal((await adapters.orchestrator.runApproved('orch-a')).task.state, 'completed');
  assert.equal((await adapters.github.getCommit('a'.repeat(40))).exists, true);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.url.startsWith('http://127.0.0.1:')));
  assert.ok(calls.some(call => call.authorization === 'Bearer ' + 'd'.repeat(40)));
  assert.ok(calls.some(call => call.authorization === 'Bearer ' + 'o'.repeat(40)));
});

test('HTTP adapters honor loopback URL overrides from protected process environment', async () => {
  const previousDots = process.env.HF_DOTS_URL;
  const previousOrchestrator = process.env.HF_ORCHESTRATOR_URL;
  const calls = [];
  process.env.HF_DOTS_URL = 'http://127.0.0.1:18804';
  process.env.HF_ORCHESTRATOR_URL = 'http://127.0.0.1:18805';
  try {
    const adapters = createHttpAdapters({
      dotsToken: 'd'.repeat(40),
      orchestratorToken: 'o'.repeat(40),
      fetchImpl: async url => {
        calls.push(String(url));
        return { ok: true, status: 200, json: async () => ({ tasks: [{ id: 'missing', state: 'approved' }] }) };
      }
    });
    await adapters.dots.listTasks();
    await adapters.orchestrator.getTask('missing');
    assert.deepEqual(calls, [
      'http://127.0.0.1:18804/v1/tasks',
      'http://127.0.0.1:18805/api/tasks'
    ]);
  } finally {
    if (previousDots === undefined) delete process.env.HF_DOTS_URL;
    else process.env.HF_DOTS_URL = previousDots;
    if (previousOrchestrator === undefined) delete process.env.HF_ORCHESTRATOR_URL;
    else process.env.HF_ORCHESTRATOR_URL = previousOrchestrator;
  }
});
