'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runOllamaBenchmark } = require('./ollama-worker-benchmark.cjs');

test('Ollama benchmark measures actual local inference concurrency without storing prompts', async () => {
  const calls = [];
  const result = await runOllamaBenchmark({
    baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', workers: 2, tasks: 4,
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, method: options.method || 'GET', body: options.body });
      if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'qwen2.5:3b' }] });
      return Response.json({ model: 'qwen2.5:3b', response: 'READY', eval_count: 8 });
    }
  });
  assert.equal(result.successes, 4);
  assert.equal(result.failures.length, 0);
  assert.equal(result.generatedTokens, 32);
  assert.equal(result.modelPullPerformed, false);
  assert.equal(calls.filter(c => c.url.endsWith('/api/generate')).length, 4);
  assert.equal(JSON.stringify(result).includes('Return only the word READY'), false);
});

test('Ollama benchmark rejects remote endpoints before making network calls', async () => {
  let calls = 0;
  await assert.rejects(() => runOllamaBenchmark({
    baseUrl: 'https://ollama.example.org', fetchImpl: async () => { calls++; }
  }), /must_be_loopback/);
  assert.equal(calls, 0);
});

test('Ollama benchmark does not pull a model that is not already installed', async () => {
  const paths = [];
  await assert.rejects(() => runOllamaBenchmark({
    baseUrl: 'http://127.0.0.1:11434', model: 'missing-model', workers: 1, tasks: 1,
    fetchImpl: async url => { paths.push(url); return Response.json({ models: [] }); }
  }), /model_not_installed_no_pull_performed/);
  assert.deepEqual(paths, ['http://127.0.0.1:11434/api/tags']);
});
