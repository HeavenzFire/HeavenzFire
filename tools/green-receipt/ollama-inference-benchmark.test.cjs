'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runBenchmark, endpointUrl } = require('./ollama-inference-benchmark.cjs');

function fakeFetch() {
  let generated = 0;
  return async (url, options = {}) => {
    if (url.pathname === '/api/tags') {
      return { ok: true, json: async () => ({ models: [{ name: 'test-model' }] }) };
    }
    if (url.pathname === '/api/generate' && options.method === 'POST') {
      generated++;
      return { ok: true, json: async () => ({
        model: 'test-model', done: true, eval_count: 20 + generated,
        eval_duration: 500000000, response: 'measured response ' + generated
      }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('benchmark computes throughput only from completed model eval metrics', async () => {
  const result = await runBenchmark({
    endpoint: 'http://127.0.0.1:11434', model: 'test-model',
    fetchImpl: fakeFetch(), warmups: 1, samples: 3
  });
  assert.equal(result.benchmark, 'ollama-local-inference');
  assert.equal(result.successes, 3);
  assert.equal(result.generatedTokens, 69);
  assert.equal(result.generatedTokensPerSecond, 46);
  assert.equal(result.modelPulls, false);
  assert.equal(result.externalNetworkCalls, 0);
  assert.equal(result.responseHashes.length, 3);
});

test('benchmark rejects a model absent from local inventory without attempting a pull', async () => {
  await assert.rejects(() => runBenchmark({
    endpoint: 'http://127.0.0.1:11434', model: 'missing',
    fetchImpl: async () => ({ ok: true, json: async () => ({ models: [] }) }),
    warmups: 0, samples: 3
  }), /inference_model_not_preinstalled/);
});

test('benchmark rejects remote endpoints and incomplete generation metrics', async () => {
  assert.throws(() => endpointUrl('https://example.com'), /inference_endpoint_not_loopback/);
  await assert.rejects(() => runBenchmark({
    endpoint: 'http://localhost:11434', model: 'test-model',
    fetchImpl: async url => url.pathname === '/api/tags'
      ? ({ ok: true, json: async () => ({ models: [{ name: 'test-model' }] }) })
      : ({ ok: true, json: async () => ({ model: 'test-model', done: true, eval_count: 0, eval_duration: 0 }) }),
    warmups: 0, samples: 3
  }), /inference_response_metrics_invalid/);
});
