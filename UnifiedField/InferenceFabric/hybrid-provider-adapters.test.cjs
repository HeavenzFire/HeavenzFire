'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOllamaAdapter, createLocalOpenAICompatibleAdapter, createOpenAICompatibleAdapter, createLMStudioAdapter, createLocalAIAdapter, createVllmAdapter, createSGLangAdapter, createLemonadeAdapter } = require('./hybrid-provider-adapters.cjs');

function response(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    redirected: false,
    headers: { get: name => headers[name.toLowerCase()] || null },
    text: async () => typeof body === 'string' ? body : JSON.stringify(body)
  };
}

test('Ollama adapter uses loopback chat endpoint and sends no credential header', async () => {
  let captured;
  const adapter = createOllamaAdapter({
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response(200, { message: { role: 'assistant', content: 'local-ok' }, done: true });
    }
  });
  const result = await adapter({
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    payload: { messages: [{ role: 'user', content: 'hello' }] }
  });
  assert.match(captured.url, /^http:\/\/127\.0\.0\.1:11434\/api\/chat$/);
  assert.equal(captured.options.redirect, 'manual');
  assert.equal(captured.options.headers.authorization, undefined);
  assert.equal(result.message.content, 'local-ok');
});

test('Ollama adapter refuses non-loopback endpoints', async () => {
  const adapter = createOllamaAdapter({ fetchImpl: async () => response(200, {}) });
  await assert.rejects(adapter({
    endpoint: 'http://192.168.1.20:11434',
    model: 'qwen2.5:0.5b',
    payload: { input: 'hello' }
  }), /ollama_endpoint_must_be_loopback/);
});

test('adapter enforces a bounded timeout and aborts the provider request', async () => {
  let signal;
  const adapter = createOllamaAdapter({
    timeoutMs: 1000,
    fetchImpl: (_url, options) => {
      signal = options.signal;
      return new Promise(() => {});
    }
  });
  await assert.rejects(adapter({
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    payload: { input: 'hello' }
  }), error => error.message === 'provider_timeout');
  assert.equal(signal.aborted, true);
});

test('OpenAI-compatible adapter uses HTTPS, exact endpoint path, and environment credential', async () => {
  let captured;
  const adapter = createOpenAICompatibleAdapter({
    getEnv: name => name === 'EXAMPLE_API_KEY' ? 'test-secret-value' : undefined,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response(200, { choices: [{ message: { content: 'online-ok' } }] });
    }
  });
  const result = await adapter({
    endpoint: 'https://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'EXAMPLE_API_KEY',
    payload: { messages: [{ role: 'user', content: 'hello' }], max_tokens: 128 }
  });
  assert.equal(captured.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(captured.options.headers.authorization, 'Bearer test-secret-value');
  assert.equal(captured.options.redirect, 'manual');
  assert.equal(result.choices[0].message.content, 'online-ok');
});

test('online adapter requires an environment variable reference and configured secret', async () => {
  const adapter = createOpenAICompatibleAdapter({
    getEnv: () => undefined,
    fetchImpl: async () => response(200, {})
  });
  await assert.rejects(adapter({
    endpoint: 'https://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'EXAMPLE_API_KEY',
    payload: { input: 'hello' }
  }), /online_credential_missing/);
  await assert.rejects(adapter({
    endpoint: 'https://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'not a variable',
    payload: { input: 'hello' }
  }), /online_credential_reference_required/);
});

test('online adapter refuses HTTP and never follows redirects', async () => {
  const adapter = createOpenAICompatibleAdapter({
    getEnv: () => 'test-secret-value',
    fetchImpl: async () => response(302, { location: 'https://other.example' })
  });
  await assert.rejects(adapter({
    endpoint: 'http://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'EXAMPLE_API_KEY',
    payload: { input: 'hello' }
  }), /unsafe_provider_endpoint/);
  const httpsAdapter = createOpenAICompatibleAdapter({
    getEnv: () => 'test-secret-value',
    fetchImpl: async () => response(302, { location: 'https://other.example' })
  });
  await assert.rejects(httpsAdapter({
    endpoint: 'https://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'EXAMPLE_API_KEY',
    payload: { input: 'hello' }
  }), /provider_redirect_blocked/);
});

test('response size and malformed JSON are rejected', async () => {
  const large = createOllamaAdapter({
    maxResponseBytes: 1024,
    fetchImpl: async () => response(200, 'x'.repeat(1100))
  });
  await assert.rejects(large({
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    payload: { input: 'hello' }
  }), /provider_response_too_large/);
  const malformed = createOllamaAdapter({
    fetchImpl: async () => response(200, '{broken')
  });
  await assert.rejects(malformed({
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    payload: { input: 'hello' }
  }), /provider_invalid_json/);
});

test('HTTP errors expose status only, not response body', async () => {
  const adapter = createOpenAICompatibleAdapter({
    getEnv: () => 'test-secret-value',
    fetchImpl: async () => response(401, { error: 'PRIVATE_SERVER_DETAIL' })
  });
  await assert.rejects(adapter({
    endpoint: 'https://api.example.com/v1',
    model: 'example-model',
    credentialEnv: 'EXAMPLE_API_KEY',
    payload: { input: 'hello' }
  }), error => error.message === 'provider_http_error_401' && !error.message.includes('PRIVATE_SERVER_DETAIL'));
});

test('streaming response limit cancels oversized bodies before buffering the full response', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('x'.repeat(1100)));
      controller.close();
    }
  });
  const adapter = createOllamaAdapter({
    maxResponseBytes: 1024,
    fetchImpl: async () => ({
      status: 200, ok: true, redirected: false,
      headers: { get: () => null },
      body,
      text: async () => ''
    })
  });
  await assert.rejects(adapter({
    endpoint: 'http://127.0.0.1:11434',
    model: 'qwen2.5:0.5b',
    payload: { input: 'hello' }
  }), /provider_response_too_large/);
});
test('local OpenAI-compatible adapter supports the loopback Digital Brain inference gateway without credentials', async () => {
  let captured;
  const adapter = createLocalOpenAICompatibleAdapter({
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response(200, { choices: [{ message: { content: 'local-gateway-ok' } }] });
    }
  });
  const result = await adapter({
    endpoint: 'http://127.0.0.1:11800/v1',
    model: 'local-model',
    payload: { messages: [{ role: 'user', content: 'hello' }] }
  });
  assert.equal(captured.url, 'http://127.0.0.1:11800/v1/chat/completions');
  assert.equal(captured.options.headers.authorization, undefined);
  assert.equal(captured.options.redirect, 'manual');
  assert.equal(result.choices[0].message.content, 'local-gateway-ok');
});

test('local OpenAI-compatible adapter refuses non-loopback hosts', async () => {
  const adapter = createLocalOpenAICompatibleAdapter({ fetchImpl: async () => response(200, {}) });
  await assert.rejects(adapter({
    endpoint: 'http://192.168.1.30:11800/v1',
    model: 'local-model',
    payload: { input: 'hello' }
  }), /local_openai_endpoint_must_be_loopback/);
});

test('LM Studio, LocalAI, vLLM, and SGLang adapters share the safe loopback OpenAI contract', async () => {
  const engines = [
    ['LM Studio', createLMStudioAdapter, 'http://127.0.0.1:1234/v1/chat/completions'],
    ['LocalAI', createLocalAIAdapter, 'http://127.0.0.1:8080/v1/chat/completions'],
    ['vLLM', createVllmAdapter, 'http://127.0.0.1:8000/v1/chat/completions'],
    ['SGLang', createSGLangAdapter, 'http://127.0.0.1:30000/v1/chat/completions']
  ];
  for (const [name, factory, expectedUrl] of engines) {
    let captured;
    const adapter = factory({
      fetchImpl: async (url, options) => {
        captured = { url: String(url), options };
        return response(200, { choices: [{ message: { content: name + '-ok' } }] });
      }
    });
    const result = await adapter({
      endpoint: expectedUrl.replace('/chat/completions', ''),
      model: 'small-local-model',
      payload: { messages: [{ role: 'user', content: 'probe' }] }
    });
    assert.equal(captured.url, expectedUrl);
    assert.equal(captured.options.headers.authorization, undefined);
    assert.equal(captured.options.redirect, 'manual');
    assert.equal(result.choices[0].message.content, name + '-ok');
    await assert.rejects(factory({ fetchImpl: async () => response(200, {}) })({
      endpoint: 'http://192.0.2.10:8000/v1',
      model: 'small-local-model',
      payload: { input: 'probe' }
    }), /local_openai_endpoint_must_be_loopback/);
  }
});

test('Lemonade adapter supports its Windows /api/v1 OpenAI-compatible endpoint', async () => {
  let captured;
  const adapter = createLemonadeAdapter({
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response(200, { choices: [{ message: { content: 'lemonade-ok' } }] });
    }
  });
  const result = await adapter({
    endpoint: 'http://127.0.0.1:8000/api/v1',
    model: 'local-model',
    payload: { messages: [{ role: 'user', content: 'probe' }] }
  });
  assert.equal(captured.url, 'http://127.0.0.1:8000/api/v1/chat/completions');
  assert.equal(captured.options.headers.authorization, undefined);
  assert.equal(result.choices[0].message.content, 'lemonade-ok');
  await assert.rejects(adapter({
    endpoint: 'http://192.0.2.20:8000/api/v1',
    model: 'local-model',
    payload: { input: 'probe' }
  }), /local_openai_endpoint_must_be_loopback/);
});
