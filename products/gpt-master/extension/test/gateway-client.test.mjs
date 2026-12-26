import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayClient, normalizeGatewayBase, parseModels } from '../gateway-client.mjs';

const token = 'x'.repeat(40);
const health = {
  service: 'heavenzfire-ai-gateway',
  security: { auth_required: true, authenticated: true }
};

test('gateway base is restricted to exact IPv4 loopback port 11800', () => {
  assert.equal(normalizeGatewayBase(), 'http://127.0.0.1:11800');
  for (const value of [
    'http://localhost:11800',
    'http://127.0.0.1:11820',
    'https://127.0.0.1:11800',
    'http://127.0.0.1:11800/path',
    'http://user:pass@127.0.0.1:11800'
  ]) assert.throws(() => normalizeGatewayBase(value));
});

test('model parser validates and deduplicates model IDs', () => {
  const models = parseModels({ data: [
    { id: 'ollama/qwen', provider: 'ollama' },
    { id: 'ollama/qwen', provider: 'ollama' },
    { id: '', provider: 'bad' },
    null,
    { id: 'llamacpp/qwen', provider: 'llamacpp' }
  ] });
  assert.deepEqual(models.map(item => item.id), ['ollama/qwen', 'llamacpp/qwen']);
});

test('legacy unauthenticated gateway is rejected at handshake', async () => {
  const client = createGatewayClient({
    token,
    fetchImpl: async () => new Response(JSON.stringify({ service: 'heavenzfire-ai-gateway', ok: true }), { status: 200 })
  });
  await assert.rejects(client.health(), /gateway_authenticated_handshake_required/);
});

test('authenticated handshake sends bearer token and discovers models', async () => {
  const seen = [];
  const client = createGatewayClient({
    token,
    fetchImpl: async (url, options) => {
      seen.push({ path: new URL(url).pathname, authorization: options.headers.authorization });
      if (new URL(url).pathname === '/health') return new Response(JSON.stringify(health), { status: 200 });
      return new Response(JSON.stringify({ data: [{ id: 'ollama/qwen', provider: 'ollama' }] }), { status: 200 });
    }
  });
  assert.deepEqual(await client.health(), health);
  assert.equal((await client.models())[0].id, 'ollama/qwen');
  assert.equal(seen.length, 2);
  assert.ok(seen.every(item => item.authorization === 'Bearer ' + token));
});

test('chat request is bounded and returns assistant content', async () => {
  let sent;
  const client = createGatewayClient({
    token,
    fetchImpl: async (_url, options) => {
      sent = JSON.parse(options.body);
      return new Response(JSON.stringify({
        model: 'ollama/qwen',
        choices: [{ message: { content: 'local answer' } }]
      }), { status: 200 });
    }
  });
  const result = await client.chat({ model: 'ollama/qwen', messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(result.content, 'local answer');
  assert.equal(sent.stream, false);
  assert.equal(sent.model, 'ollama/qwen');
  await assert.rejects(client.chat({ model: 'x', messages: [{ role: 'user', content: 'a'.repeat(24001) }] }), /messages_invalid/);
});
