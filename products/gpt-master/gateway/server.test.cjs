'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGatewayServer, validateFabricUrl, isLoopback } = require('./server.cjs');

const TOKEN = 'local-test-token-'.padEnd(40, 'x');
const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

async function withServer(options, run) {
  const server = createGatewayServer({
    token: TOKEN,
    port: 0,
    extensionOrigin: ORIGIN,
    fetchImpl: async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === '/health') return new Response(JSON.stringify({
        providers: { ollama: { ok: true }, llamacpp: { ok: true } },
        models_available: 2
      }), { status: 200 });
      if (path === '/v1/models') return new Response(JSON.stringify({
        object: 'list', data: [{ id: 'ollama/qwen', provider: 'ollama' }]
      }), { status: 200 });
      if (path === '/api/providers') return new Response(JSON.stringify({ ollama: { ok: true } }), { status: 200 });
      if (path === '/v1/chat/completions') return new Response(JSON.stringify({
        model: 'ollama/qwen',
        choices: [{ message: { content: 'local response' } }]
      }), { status: 200 });
      return new Response('{}', { status: 404 });
    },
    ...options
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('only exact local fabric endpoint is accepted', () => {
  assert.equal(validateFabricUrl('http://127.0.0.1:11820'), 'http://127.0.0.1:11820');
  assert.throws(() => validateFabricUrl('http://example.com:11820'));
  assert.throws(() => validateFabricUrl('http://127.0.0.1:11820/path'));
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('192.168.1.10'), false);
});

test('gateway refuses to start without a strong local token', () => {
  assert.throws(() => createGatewayServer({ token: 'short' }), /at_least_32_bytes/);
});

test('unauthenticated requests are rejected', async () => {
  await withServer({}, async port => {
    const response = await fetch('http://127.0.0.1:' + port + '/health');
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'gateway_auth_required');
  });
});

test('wrong extension origin is rejected even with the correct token', async () => {
  await withServer({}, async port => {
    const response = await fetch('http://127.0.0.1:' + port + '/health', {
      headers: { authorization: 'Bearer ' + TOKEN, origin: 'https://attacker.invalid' }
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'extension_origin_rejected');
  });
});

test('extension preflight accepts only the configured origin and allowed headers', async () => {
  await withServer({}, async port => {
    const response = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
      method: 'OPTIONS',
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' }
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
    assert.equal(await response.text(), '');
  });
});

test('authenticated extension can discover models and health reports authenticated mode', async () => {
  await withServer({}, async port => {
    const headers = { authorization: 'Bearer ' + TOKEN, origin: ORIGIN };
    const healthResponse = await fetch('http://127.0.0.1:' + port + '/health', { headers });
    assert.equal(healthResponse.status, 200);
    const health = await healthResponse.json();
    assert.equal(health.security.auth_required, true);
    assert.equal(health.security.authenticated, true);
    const modelsResponse = await fetch('http://127.0.0.1:' + port + '/v1/models', { headers });
    assert.equal(modelsResponse.status, 200);
    assert.equal((await modelsResponse.json()).data[0].id, 'ollama/qwen');
  });
});

test('chat endpoint rejects non-JSON content types before parsing', async () => {
  await withServer({}, async port => {
    const response = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + TOKEN, origin: ORIGIN, 'content-type': 'text/plain' },
      body: '{}'
    });
    assert.equal(response.status, 415);
    assert.equal((await response.json()).error.code, 'content_type_must_be_application_json');
  });
});

test('oversized upstream bodies are rejected before JSON parsing', async () => {
  await withServer({
    fetchImpl: async () => new Response('x'.repeat(2 * 1024 * 1024 + 1), { status: 200 })
  }, async port => {
    const response = await fetch('http://127.0.0.1:' + port + '/v1/models', {
      headers: { authorization: 'Bearer ' + TOKEN, origin: ORIGIN }
    });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error.code, 'gateway_upstream_error');
  });
});

test('chat requests cannot select streaming or bypass explicit model routing', async () => {
  await withServer({}, async port => {
    const headers = { authorization: 'Bearer ' + TOKEN, origin: ORIGIN, 'content-type': 'application/json' };
    const stream = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
      method: 'POST', headers, body: JSON.stringify({
        model: 'ollama/qwen', messages: [{ role: 'user', content: 'hello' }], stream: true
      })
    });
    assert.equal(stream.status, 400);
    assert.equal((await stream.json()).error.code, 'streaming_not_yet_supported_by_local_fabric');
    const response = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
      method: 'POST', headers, body: JSON.stringify({
        model: 'ollama/qwen', messages: [{ role: 'user', content: 'hello' }], stream: false
      })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).choices[0].message.content, 'local response');
  });
});
