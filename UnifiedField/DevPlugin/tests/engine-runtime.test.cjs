'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ENGINES, resolveEndpoint, inferEngine, digestOutput } = require('../engine-runtime.cjs');

test('runtime exposes only the 10 executable chat and embedding adapters, not Muse', () => {
  assert.equal(Object.keys(ENGINES).length, 10);
  assert.equal(Object.hasOwn(ENGINES, 'supplied-muse'), false);
});

test('runtime endpoint defaults and overrides are loopback-only', () => {
  assert.equal(resolveEndpoint('ollama', {}), 'http://127.0.0.1:11434');
  assert.equal(resolveEndpoint('vllm', { HF_INFER_VLLM_URL: 'http://127.0.0.1:9000' }), 'http://127.0.0.1:9000');
  for (const value of ['https://example.com', 'http://192.168.1.2:8000', 'http://127.0.0.1:8000/path?x=1', 'http://user:pass@127.0.0.1']) {
    assert.throws(() => resolveEndpoint('vllm', { HF_INFER_VLLM_URL: value }), /loopback/);
  }
});

test('Ollama adapter invokes real chat protocol and returns response', async () => {
  let observed;
  const result = await inferEngine({
    engine: 'ollama', model: 'qwen-test', prompt: 'prove execution',
    env: {}, fetchImpl: async (url, init) => {
      observed = { url: String(url), body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ model: 'qwen-test', message: { content: 'inference-output' } }), { status: 200 });
    }
  });
  assert.equal(observed.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(observed.body.stream, false);
  assert.equal(result.output, 'inference-output');
});

test('OpenAI-compatible adapter invokes chat completions protocol', async () => {
  let observed;
  const result = await inferEngine({
    engine: 'vllm', model: 'test-model', prompt: 'execute',
    fetchImpl: async (url, init) => {
      observed = { url: String(url), body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ model: 'test-model', choices: [{ message: { content: 'vllm-output' } }] }), { status: 200 });
    }
  });
  assert.equal(observed.url, 'http://127.0.0.1:8000/v1/chat/completions');
  assert.equal(result.output, 'vllm-output');
});

test('failed HTTP response and malformed output fail closed', async () => {
  await assert.rejects(() => inferEngine({ engine: 'vllm', model: 'm', prompt: 'x', fetchImpl: async () => new Response('{}', { status: 503 }) }), /engine_http_503/);
  await assert.rejects(() => inferEngine({ engine: 'vllm', model: 'm', prompt: 'x', fetchImpl: async () => new Response('{"choices":[]}', { status: 200 }) }), /engine_output_invalid/);
});

test('ONNX adapter rejects unsupported chat task and unknown engines are denied', async () => {
  await assert.rejects(() => inferEngine({ engine: 'onnx-runtime', task: 'chat', model: 'm', prompt: 'x' }), /engine_capability_not_supported/);
  await assert.rejects(() => inferEngine({ engine: 'whisper', task: 'chat', model: 'm', prompt: 'x' }), /engine_not_executable/);
});

test('output digest is deterministic and changes with output', () => {
  assert.equal(digestOutput('abc'), digestOutput('abc'));
  assert.notEqual(digestOutput('abc'), digestOutput('abd'));
});
