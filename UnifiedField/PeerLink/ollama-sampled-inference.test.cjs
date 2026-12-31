'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runSampledOllamaInference } = require('./ollama-sampled-inference.cjs');
const dots = Array.from({ length: 125 }, (_, i) => ({ id: 'dot-' + i, value: i }));

test('Ollama unavailable fails closed with zero inference events', async () => {
  let calls = 0;
  const result = await runSampledOllamaInference({ dots, fetchImpl: async () => { calls++; throw new Error('ECONNREFUSED'); } });
  assert.equal(calls, 1); assert.equal(result.assignments, 125); assert.equal(result.inferenceEvents, 0);
  assert.equal(result.inferenceRequests, 0); assert.equal(result.probeFailures, 1); assert.equal(result.modelPullPerformed, false);
});

test('model absence prevents generate requests', async () => {
  const paths = [];
  const result = await runSampledOllamaInference({ dots, fetchImpl: async url => { paths.push(url); return { ok: true, json: async () => ({ models: [{ name: 'other:latest' }] }) }; } });
  assert.equal(paths.length, 1); assert.match(paths[0], /api\/tags$/); assert.equal(result.inferenceEvents, 0);
  assert.equal(result.reason, 'configured_model_not_present');
});

test('present model executes at most 100 sampled generate requests', async () => {
  const paths = [];
  const result = await runSampledOllamaInference({ dots, model: 'qwen2.5:3b', fetchImpl: async (url, options = {}) => {
    paths.push(url); if (options.method !== 'POST') return { ok: true, json: async () => ({ models: [{ name: 'qwen2.5:3b' }] }) };
    return { ok: true, json: async () => ({ response: 'completed', eval_count: 3 }) };
  } });
  assert.equal(result.assignments, 125); assert.equal(result.sampledAssignments, 100); assert.equal(result.inferenceRequests, 100);
  assert.equal(result.inferenceEvents, 100); assert.equal(result.inferenceFailures, 0);
  assert.equal(paths.filter(x => x.endsWith('/api/generate')).length, 100);
});

test('non-loopback endpoint is rejected before network access', async () => {
  let calls = 0;
  const result = await runSampledOllamaInference({ dots, baseUrl: 'https://example.com', fetchImpl: async () => { calls++; throw new Error('must_not_call'); } });
  assert.equal(calls, 0); assert.equal(result.inferenceEvents, 0); assert.equal(result.reason, 'invalid_or_unauthorized_endpoint_configuration');
});


test('remote HTTPS endpoint is denied unless explicitly enabled and authenticated', async () => {
  const previousAllow = process.env.HF_OLLAMA_ALLOW_REMOTE;
  const previousToken = process.env.HF_OLLAMA_BEARER_TOKEN;
  let calls = 0;
  try {
    delete process.env.HF_OLLAMA_ALLOW_REMOTE;
    delete process.env.HF_OLLAMA_BEARER_TOKEN;
    const denied = await runSampledOllamaInference({ dots, baseUrl: 'https://inference.example.test', fetchImpl: async () => { calls++; throw new Error('must_not_call'); } });
    assert.equal(denied.available, false);
    assert.equal(calls, 0);
    process.env.HF_OLLAMA_ALLOW_REMOTE = 'true';
    const noToken = await runSampledOllamaInference({ dots, baseUrl: 'https://inference.example.test', fetchImpl: async () => { calls++; throw new Error('must_not_call'); } });
    assert.equal(noToken.available, false);
    assert.equal(calls, 0);
    process.env.HF_OLLAMA_BEARER_TOKEN = 'test-only-token';
    const seen = [];
    const result = await runSampledOllamaInference({ dots, baseUrl: 'https://inference.example.test', model: 'qwen2.5:3b', sampleLimit: 2, fetchImpl: async (url, options = {}) => {
      seen.push({ url, authorization: options.headers && options.headers.Authorization });
      if (options.method !== 'POST') return { ok: true, json: async () => ({ models: [{ name: 'qwen2.5:3b' }] }) };
      return { ok: true, json: async () => ({ response: 'completed' }) };
    } });
    assert.equal(result.inferenceEvents, 2);
    assert.equal(seen.length, 3);
    assert.ok(seen.every(item => item.authorization === 'Bearer test-only-token'));
  } finally {
    if (previousAllow === undefined) delete process.env.HF_OLLAMA_ALLOW_REMOTE; else process.env.HF_OLLAMA_ALLOW_REMOTE = previousAllow;
    if (previousToken === undefined) delete process.env.HF_OLLAMA_BEARER_TOKEN; else process.env.HF_OLLAMA_BEARER_TOKEN = previousToken;
  }
});

test('remote HTTP and URL-embedded credentials are rejected', async () => {
  const previousAllow = process.env.HF_OLLAMA_ALLOW_REMOTE;
  const previousToken = process.env.HF_OLLAMA_BEARER_TOKEN;
  let calls = 0;
  try {
    process.env.HF_OLLAMA_ALLOW_REMOTE = 'true';
    process.env.HF_OLLAMA_BEARER_TOKEN = 'test-only-token';
    for (const baseUrl of ['http://inference.example.test', 'https://user:pass@inference.example.test']) {
      const result = await runSampledOllamaInference({ dots, baseUrl, fetchImpl: async () => { calls++; throw new Error('must_not_call'); } });
      assert.equal(result.available, false);
    }
    assert.equal(calls, 0);
  } finally {
    if (previousAllow === undefined) delete process.env.HF_OLLAMA_ALLOW_REMOTE; else process.env.HF_OLLAMA_ALLOW_REMOTE = previousAllow;
    if (previousToken === undefined) delete process.env.HF_OLLAMA_BEARER_TOKEN; else process.env.HF_OLLAMA_BEARER_TOKEN = previousToken;
  }
});
