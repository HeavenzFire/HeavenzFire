import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderRouter } from '../src/provider-router.mjs';

test('local Ollama stream is parsed into normalized deltas', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }));
    return new Response(
      '{"message":{"content":"hello "},"done":false}\n{"message":{"content":"world"},"done":true}\n',
      { headers: { 'Content-Type': 'application/x-ndjson' } }
    );
  };
  const router = new ProviderRouter({ fetchImpl });
  const chunks = [];
  for await (const chunk of router.chat({ messages: [{ role: 'user', content: 'hi' }], local: { model: 'qwen2.5:3b' } })) chunks.push(chunk);
  assert.deepEqual(chunks.map(x => x.text), ['hello ', 'world']);
  assert.match(calls[0].url, /127\.0\.0\.1:11434\/api\/chat$/);
});

test('offline mode does not contact an unconfigured remote endpoint', async () => {
  const calls = [];
  const router = new ProviderRouter({ fetchImpl: async url => { calls.push(url); throw new Error('offline'); } });
  const chunks = [];
  for await (const chunk of router.chat({ messages: [], local: {}, remote: null })) chunks.push(chunk);
  assert.equal(calls.length, 0);
  assert.equal(chunks[0].type, 'offline');
});

test('remote fallback requires permission and uses runtime key only in Authorization header', async () => {
  let seenAuthorization = '';
  const router = new ProviderRouter({
    permissions: async () => true,
    fetchImpl: async (_url, options) => {
      seenAuthorization = options.headers.Authorization;
      return new Response('{"message":{"content":"remote"},"done":true}\n');
    }
  });
  const chunks = [];
  for await (const chunk of router.chat({
    messages: [], local: {}, remote: {
      endpoint: 'https://api.example.test/v1/chat/completions',
      model: 'user-model', apiKey: 'runtime-secret-key'
    }
  })) chunks.push(chunk);
  assert.equal(seenAuthorization, 'Bearer runtime-secret-key');
  assert.equal(chunks[0].text, 'remote');
});
