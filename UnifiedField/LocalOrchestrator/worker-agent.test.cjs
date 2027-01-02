'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createWorkerAgent, writeEvidence } = require('./worker-agent.cjs');

function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

test('worker registers and reports idle heartbeat without inventing active work', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    const payload = String(url).endsWith('/register')
      ? { ok: true, worker: { workerId: 'worker-01', status: 'idle' } }
      : String(url).endsWith('/heartbeat-worker')
        ? { ok: true, worker: { workerId: 'worker-01', status: 'idle' } }
        : { ok: true, task: null, reason: 'no_matching_task' };
    return { ok: true, status: 200, json: async () => payload };
  };
  const worker = createWorkerAgent({ apiToken: 'x'.repeat(48), workerId: 'worker-01', fetchImpl, outputDir: os.tmpdir(), freeMemoryBytes: () => 8 * 1024 * 1024 * 1024 });
  const result = await worker.runOnce();
  assert.equal(result.state, 'idle');
  assert.equal(calls.filter(c => c.url.endsWith('/register')).length, 1);
  assert.equal(calls.filter(c => c.url.endsWith('/heartbeat-worker')).length, 1);
  assert.ok(calls.every(c => c.options.headers.authorization === 'Bearer ' + 'x'.repeat(48)));
});

test('worker completes approved work, stores review-required evidence and never sends tool definitions', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-worker-agent-'));
  const output = 'A bounded analysis proposal.';
  const calls = [];
  const fetchImpl = async (url, options) => {
    const route = new URL(url).pathname;
    calls.push({ route, options });
    let payload;
    if (route.endsWith('/register')) payload = { ok: true, worker: { workerId: 'worker-02' } };
    else if (route.endsWith('/heartbeat-worker')) payload = { ok: true };
    else if (route.endsWith('/claim')) payload = { ok: true, task: { taskId: 'task-02', goal: 'Review the system safely.', attempts: 1, fenceGeneration: 1, lease: { fenceGeneration: 1 } }, leaseToken: 'l'.repeat(48) };
    else if (route.endsWith('/complete')) payload = { ok: true, task: { status: 'completed' } };
    else if (route.endsWith('/api/chat')) {
      const body = JSON.parse(options.body);
      assert.equal(body.stream, false);
      assert.equal(body.tools, undefined);
      assert.match(body.messages[0].content, /no tools/i);
      assert.match(body.messages[1].content, /untrusted data/i);
      return { ok: true, status: 200, json: async () => ({ model: 'fixture-model', message: { content: output } }) };
    } else throw new Error('unexpected route ' + route);
    return { ok: true, status: 200, json: async () => payload };
  };
  try {
    const worker = createWorkerAgent({ apiToken: 'x'.repeat(48), workerId: 'worker-02', fetchImpl, outputDir: dir, freeMemoryBytes: () => 8 * 1024 * 1024 * 1024 });
    const result = await worker.runOnce();
    assert.equal(result.state, 'completed');
    assert.equal(result.outputSha256, sha(output));
    const evidence = JSON.parse(await fs.readFile(path.join(dir, result.evidenceRef), 'utf8'));
    assert.equal(evidence.status, 'review_required');
    assert.equal(evidence.output, output);
    assert.equal(evidence.outputSha256, sha(output));
    const completion = calls.find(c => c.route.endsWith('/complete'));
    const body = JSON.parse(completion.options.body);
    assert.equal(body.outputSha256, sha(output));
    assert.equal(body.leaseToken, 'l'.repeat(48));
    assert.equal(body.fenceGeneration, 1);
    assert.equal(evidence.fenceGeneration, 1);
    assert.equal(calls.some(c => c.route.endsWith('/fail')), false);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('worker fails a task when local inference fails and requests bounded retry only for transient errors', async () => {
  const routes = [];
  const fetchImpl = async (url, options) => {
    const route = new URL(url).pathname; routes.push(route);
    if (route.endsWith('/api/chat')) return { ok: false, status: 503, json: async () => ({}) };
    const payload = route.endsWith('/claim')
      ? { ok: true, task: { taskId: 'task-03', goal: 'Analyze safely.', attempts: 1, fenceGeneration: 1, lease: { fenceGeneration: 1 } }, leaseToken: 'l'.repeat(48) }
      : { ok: true };
    return { ok: true, status: 200, json: async () => payload };
  };
  const worker = createWorkerAgent({ apiToken: 'x'.repeat(48), workerId: 'worker-03', fetchImpl, outputDir: os.tmpdir(), freeMemoryBytes: () => 8 * 1024 * 1024 * 1024 });
  const result = await worker.runOnce();
  assert.equal(result.state, 'failed');
  assert.equal(result.retryable, true);
  assert.ok(routes.some(route => route.endsWith('/fail')));
});

test('worker does not claim inference work below its free-memory admission threshold', async () => {
  const routes = [];
  const fetchImpl = async (url) => {
    const route = new URL(url).pathname; routes.push(route);
    const payload = route.endsWith('/register') ? { ok: true, worker: { workerId: 'low-memory' } } :
      route.endsWith('/heartbeat-worker') ? { ok: true } : { ok: true };
    return { ok: true, status: 200, json: async () => payload };
  };
  const worker = createWorkerAgent({
    apiToken: 'x'.repeat(48), workerId: 'low-memory', fetchImpl,
    freeMemoryBytes: () => 1024 * 1024 * 1024,
    minFreeMemoryBytes: 1536 * 1024 * 1024
  });
  const result = await worker.runOnce();
  assert.equal(result.state, 'paused_low_memory');
  assert.equal(routes.some(route => route.endsWith('/claim')), false);
});

test('worker preserves separate evidence artifacts for each retry attempt', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-worker-retries-'));
  try {
    const base = { taskId: 'task-retry', workerId: 'worker-04', output: 'same output' };
    const first = await writeEvidence(dir, { ...base, attempt: 1 });
    const second = await writeEvidence(dir, { ...base, attempt: 2 });
    assert.notEqual(first.evidenceRef, second.evidenceRef);
    const fenced = await writeEvidence(dir, { ...base, attempt: 2, fenceGeneration: 3 });
    assert.notEqual(second.evidenceRef, fenced.evidenceRef);
    assert.equal((await fs.readdir(dir)).length, 3);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('worker refuses non-loopback API and inference URLs', () => {
  assert.throws(() => createWorkerAgent({ apiToken: 'x'.repeat(48), apiUrl: 'https://example.com' }), /orchestrator_url_must_be_http_loopback/);
  assert.throws(() => createWorkerAgent({ apiToken: 'x'.repeat(48), ollamaUrl: 'http://192.0.2.1:11434' }), /ollama_url_must_be_http_loopback/);
  assert.throws(() => createWorkerAgent({ apiToken: 'x'.repeat(48), apiUrl: 'http://127.0.0.1:18797/unsafe' }), /orchestrator_url_must_be_http_loopback/);
  assert.throws(() => createWorkerAgent({ apiToken: 'short' }), /orchestrator_bearer_token_invalid/);
});

test('worker abandons completion when the lease heartbeat is rejected during inference', async () => {
  const routes = [];
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname;
    routes.push(route);
    if (route.endsWith('/api/chat')) {
      return new Promise((resolve, reject) => {
        // The worker intentionally unrefs its heartbeat timer. Keep this mocked
        // in-flight request alive long enough for the real interval to fire.
        const keepAlive = setTimeout(() => {}, 2500);
        const abort = () => {
          clearTimeout(keepAlive);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        };
        if (options.signal.aborted) return abort();
        options.signal.addEventListener('abort', abort, { once: true });
      });
    }
    if (route.endsWith('/heartbeat')) return { ok: false, status: 409, json: async () => ({ ok: false, error: 'lease_lost' }) };
    const payload = route.endsWith('/claim')
      ? { ok: true, task: { taskId: 'task-lease-loss', goal: 'Exercise lease-loss recovery.', attempts: 1, fenceGeneration: 1, lease: { fenceGeneration: 1 } }, leaseToken: 'l'.repeat(48) }
      : { ok: true };
    return { ok: true, status: 200, json: async () => payload };
  };
  const worker = createWorkerAgent({
    apiToken: 'x'.repeat(48), workerId: 'worker-lease-loss', fetchImpl,
    outputDir: os.tmpdir(), leaseMs: 1000, timeoutMs: 5000, freeMemoryBytes: () => 8 * 1024 * 1024 * 1024
  });
  const result = await worker.runOnce();
  assert.equal(result.state, 'lease_lost');
  assert.ok(routes.some(route => route.endsWith('/heartbeat')));
  assert.equal(routes.some(route => route.endsWith('/complete')), false);
  assert.equal(routes.some(route => route.endsWith('/fail')), false);
});

test('worker refuses to acknowledge completion when durable evidence writing fails', async () => {
  const routes = [];
  const fetchImpl = async (url) => {
    const route = new URL(url).pathname;
    routes.push(route);
    if (route.endsWith('/api/chat')) return { ok: true, status: 200, json: async () => ({ model: 'fault-fixture', message: { content: 'bounded result' } }) };
    const payload = route.endsWith('/claim')
      ? { ok: true, task: { taskId: 'task-evidence-fault', goal: 'Exercise evidence persistence failure.', attempts: 1, fenceGeneration: 1, lease: { fenceGeneration: 1 } }, leaseToken: 'l'.repeat(48) }
      : { ok: true };
    return { ok: true, status: 200, json: async () => payload };
  };
  const worker = createWorkerAgent({
    apiToken: 'x'.repeat(48), workerId: 'worker-evidence-fault',
    fetchImpl, outputDir: os.tmpdir(),
    freeMemoryBytes: () => 8 * 1024 * 1024 * 1024,
    writeArtifact: async () => { throw new Error('evidence_disk_full'); }
  });
  const result = await worker.runOnce();
  assert.equal(result.state, 'failed');
  assert.equal(result.retryable, false);
  assert.ok(routes.some(route => route.endsWith('/fail')));
  assert.equal(routes.some(route => route.endsWith('/complete')), false);
});

