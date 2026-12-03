'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTaskerServer } = require('./tasker-server.cjs');
const { createWorkerAgent } = require('./worker-agent.cjs');

test('local worker agent executes only its registered handler and submits a durable receipt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-worker-agent-'));
  const apiToken = 'test-tasker-api-token-123456789012';
  const app = createTaskerServer({
    port: 0, apiToken, ledgerPath: path.join(dir, 'jobs.jsonl'), workerTaskTypes: ['test.echo']
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  try {
    const adminHeaders = { authorization: 'Bearer ' + apiToken, 'content-type': 'application/json' };
    const registration = await fetch(base + '/api/workers/register', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ name: 'isolated-process-worker', capabilities: ['test.echo'] })
    });
    const { worker, token } = await registration.json();
    await fetch(base + '/api/worker-tasks', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ type: 'test.echo', payload: { value: 'real handler invocation' } })
    });
    let calls = 0;
    const agent = createWorkerAgent({
      baseUrl: base, workerId: worker.id, token,
      handlers: { 'test.echo': async (payload, context) => { calls += 1; return { output: payload.value.toUpperCase(), key: context.idempotencyKey }; } }
    });
    const result = await agent.runOnce({ leaseMs: 5000 });
    assert.equal(result.state, 'completed');
    assert.equal(result.result.output, 'REAL HANDLER INVOCATION');
    assert.equal(calls, 1);
    assert.equal((await agent.runOnce()).state, 'idle');
    const tasks = await fetch(base + '/api/worker-tasks', { headers: adminHeaders });
    assert.equal((await tasks.json()).tasks[0].state, 'completed');
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('worker agent refuses plaintext transport to a non-loopback host', () => {
  assert.throws(() => createWorkerAgent({ baseUrl: 'http://192.0.2.10:18810', workerId: 'id', token: 'x'.repeat(40), handlers: {} }), /requires_https/);
});
