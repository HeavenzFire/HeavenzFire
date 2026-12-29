'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createInferenceMesh } = require('./inference-mesh.cjs');

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

test('loopback Ollama cached model performs real local inference and signs separate records', async () => {
  const calls = [];
  const mesh = createInferenceMesh({ fetchImpl: async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    if (String(url).endsWith('/api/tags')) return response({ models: [{ name: 'qwen2.5:0.5b' }] });
    if (String(url).endsWith('/api/chat')) return response({ model: 'qwen2.5:0.5b', message: { content: 'local answer' } });
    throw new Error('unexpected_url');
  }});
  const result = await mesh.infer({ requestId: 'ollama-1', prompt: 'hello' });
  assert.equal(result.inference, true);
  assert.equal(result.source, 'local-engine');
  assert.equal(result.output, 'local answer');
  assert.equal(mesh.snapshot().health.inferenceCount, 1);
  assert.equal(mesh.snapshot().assignments.length, 1);
  assert.equal(mesh.snapshot().requests.length, 1);
  assert.equal(mesh.snapshot().events.length >= 3, true);
  assert.equal(mesh.verifyLedger(), true);
  assert.equal(calls.some(call => call.url.includes('/api/pull')), false);
});

test('OpenAI-compatible loopback engine is supported and fails over only within loopback', async () => {
  const mesh = createInferenceMesh({ fetchImpl: async url => {
    const value = String(url);
    if (value.endsWith('/api/tags')) throw new Error('offline');
    if (value.endsWith('/v1/models')) return response({ data: [{ id: 'local-model' }] });
    if (value.endsWith('/v1/chat/completions')) return response({ model: 'local-model', choices: [{ message: { content: 'compatible answer' } }] });
    throw new Error('unexpected_url');
  }});
  const result = await mesh.infer({ prompt: 'hello', prefer: ['ollama', 'openai-compatible'] });
  assert.equal(result.engine, 'openai-compatible');
  assert.equal(result.inference, true);
  assert.equal(result.output, 'compatible answer');
  assert.equal(mesh.verifyLedger(), true);
});

test('GPT, Gemini and Muse supplied samples are never counted as inference', async () => {
  const mesh = createInferenceMesh({ fetchImpl: async () => { throw new Error('offline'); } });
  const result = await mesh.infer({ prompt: 'hello', brainSamples: { gpt: 'sampled GPT result', gemini: 'sampled Gemini result', muse: 'sampled Muse result' } });
  assert.equal(result.engine, 'gpt');
  assert.equal(result.source, 'supplied-result');
  assert.equal(result.inference, false);
  assert.equal(mesh.snapshot().health.inferenceCount, 0);
  assert.equal(mesh.snapshot().assignments[0].inference, false);
  assert.equal(mesh.verifyLedger(), true);
});

test('deterministic fallback is explicitly not inference', async () => {
  const mesh = createInferenceMesh({ fetchImpl: async () => { throw new Error('offline'); } });
  const result = await mesh.infer({ prompt: 'hello' });
  assert.equal(result.source, 'deterministic-fallback');
  assert.equal(result.fallback, true);
  assert.equal(result.inference, false);
  assert.equal(mesh.snapshot().health.inferenceCount, 0);
  assert.equal(mesh.snapshot().requests[0].state, 'fallback');
  assert.equal(mesh.verifyLedger(), true);
});

test('quota exhaustion skips an engine and ledger tampering is detected', async () => {
  const mesh = createInferenceMesh({ quotaLimits: { ollama: 0 }, fetchImpl: async url => {
    if (String(url).endsWith('/api/tags')) return response({ models: [{ name: 'qwen2.5:0.5b' }] });
    if (String(url).endsWith('/v1/models')) return response({ data: [{ id: 'local-model' }] });
    if (String(url).endsWith('/v1/chat/completions')) return response({ choices: [{ message: { content: 'quota failover' } }] });
    throw new Error('unexpected_url');
  }});
  const result = await mesh.infer({ prompt: 'hello' });
  assert.equal(result.engine, 'openai-compatible');
  assert.equal(mesh.verifyLedger(), true);
  const altered = mesh.snapshot().signedLedger;
  altered[0].event.type = 'tampered';
  const { verifySignedLedger } = require('./inference-mesh.cjs');
  assert.equal(verifySignedLedger(altered), false);
  const badSignature = mesh.snapshot().signedLedger;
  badSignature[0].signature = Buffer.alloc(64).toString('base64');
  assert.equal(verifySignedLedger(badSignature), false);
  assert.equal(mesh.verifyLedger(), true);
});

test('remote endpoints are rejected before any fetch', () => {
  assert.throws(() => createInferenceMesh({ ollamaUrl: 'https://example.com' }), /http_loopback/);
  assert.throws(() => createInferenceMesh({ openaiUrl: 'http://example.com' }), /http_loopback/);
});
