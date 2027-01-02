'use strict';

const { URL } = require('node:url');

const DEFAULT_TIMEOUT_MS = 120000;
const MAX_TIMEOUT_MS = 300000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function boundedInteger(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.floor(number))) : fallback;
}

function makeUrl(endpoint, path, allowedProtocols) {
  let base;
  try { base = new URL(endpoint); }
  catch { throw new Error('invalid_provider_endpoint'); }
  if (!allowedProtocols.includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('unsafe_provider_endpoint');
  }
  base.pathname = base.pathname.replace(/\/+$/, '') + path;
  return base;
}

async function readResponse(response, maxBytes) {
  const declared = Number(response.headers && response.headers.get && response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('provider_response_too_large');
  let text;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        total += item.value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new Error('provider_response_too_large'); }
        chunks.push(Buffer.from(item.value));
      }
    } finally { if (typeof reader.releaseLock === 'function') reader.releaseLock(); }
    text = Buffer.concat(chunks, total).toString('utf8');
  } else {
    text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('provider_response_too_large');

  }

  let data;
  try { data = text ? JSON.parse(text) : {}; }
  catch { throw new Error('provider_invalid_json'); }
  if (!response.ok) throw new Error('provider_http_error_' + response.status);
  return data;
}

async function requestJson(fetchImpl, url, options, maxResponseBytes, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('provider_timeout'));
    }, timeoutMs);
  });
  const request = (async () => {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    assertResponse(response);
    return readResponse(response, maxResponseBytes);
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function assertResponse(response) {
  if (!response || typeof response.text !== 'function' || typeof response.status !== 'number') {
    throw new Error('provider_invalid_response');
  }
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    throw new Error('provider_redirect_blocked');
  }
}

function normalizeMessages(payload) {
  if (Array.isArray(payload.messages) && payload.messages.length > 0) return payload.messages;
  if (typeof payload.input === 'string' && payload.input.length > 0) {
    return [{ role: 'user', content: payload.input }];
  }
  throw new Error('provider_messages_required');
}

function createOllamaAdapter({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);

  return async ({ endpoint, model, payload }) => {
    const url = makeUrl(endpoint, '/api/chat', ['http:', 'https:']);
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase())) {
      throw new Error('ollama_endpoint_must_be_loopback');
    }
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    const body = {
      model: selectedModel,
      messages: normalizeMessages(payload),
      stream: false,
      options: {
        num_predict: boundedInteger(payload.max_tokens, 512, 1, 4096),
        temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.2
      }
    };
    return requestJson(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function createOpenAICompatibleAdapter({
  fetchImpl = globalThis.fetch,
  getEnv = name => process.env[name],
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  if (typeof getEnv !== 'function') throw new TypeError('getEnv must be a function');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);

  return async ({ endpoint, model, credentialEnv, payload }) => {
    const url = makeUrl(endpoint, '/chat/completions', ['https:']);
    if (!credentialEnv || !/^[A-Z_][A-Z0-9_]{0,127}$/.test(credentialEnv)) {
      throw new Error('online_credential_reference_required');
    }
    const credential = getEnv(credentialEnv);
    if (typeof credential !== 'string' || !credential.trim()) {
      throw new Error('online_credential_missing');
    }
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    const body = {
      model: selectedModel,
      messages: normalizeMessages(payload),
      stream: false,
      max_tokens: boundedInteger(payload.max_tokens, 512, 1, 4096),
      temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.2
    };
    return requestJson(fetchImpl, url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + credential
      },
      body: JSON.stringify(body),
      redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function assertLocalEndpoint(url, errorCode) {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const ip = require('node:net').isIP(host);
  if (!(host === 'localhost' || host === '::1' || (ip === 4 && host.startsWith('127.')))) {
    throw new Error(errorCode);
  }
}
function makeVersionedUrl(endpoint, route) {
  let base;
  try { base = new URL(endpoint); } catch { throw new Error('invalid_provider_endpoint'); }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('unsafe_provider_endpoint');
  }
  const current = base.pathname.replace(/\/+$/, '');
  const suffix = current.endsWith('/v1') ? route.replace(/^\/v1/, '') : route;
  base.pathname = current + suffix;
  return base;
}

function createLocalOpenAICompatibleAdapter({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);

  return async ({ endpoint, model, payload }) => {
    const url = makeVersionedUrl(endpoint, '/v1/chat/completions');
    assertLocalEndpoint(url, 'local_openai_endpoint_must_be_loopback');
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    const body = {
      model: selectedModel,
      messages: normalizeMessages(payload),
      stream: false,
      max_tokens: boundedInteger(payload.max_tokens, 512, 1, 4096),
      temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.2
    };
    return requestJson(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function createLocalOpenAICompatibleEmbeddingsAdapter({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);
  return async ({ endpoint, model, payload }) => {
    const url = makeVersionedUrl(endpoint, '/v1/embeddings');
    assertLocalEndpoint(url, 'local_embeddings_endpoint_must_be_loopback');
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    const input = payload.input;
    if (!(typeof input === 'string' && input.length > 0) &&
        !(Array.isArray(input) && input.length > 0 && input.every(x => typeof x === 'string' && x.length > 0))) {
      throw new Error('provider_embedding_input_required');
    }
    return requestJson(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: selectedModel, input }),
      redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function createOllamaEmbeddingsAdapter({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);
  return async ({ endpoint, model, payload }) => {
    const url = makeUrl(endpoint, '/api/embed', ['http:', 'https:']);
    assertLocalEndpoint(url, 'ollama_endpoint_must_be_loopback');
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    const input = payload.input;
    if (!(typeof input === 'string' && input.length > 0) &&
        !(Array.isArray(input) && input.length > 0 && input.every(x => typeof x === 'string' && x.length > 0))) {
      throw new Error('provider_embedding_input_required');
    }
    return requestJson(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: selectedModel, input }),
      redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function createWhisperTranscriptionAdapter({
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');
  const timeout = boundedInteger(timeoutMs, DEFAULT_TIMEOUT_MS, 1000, MAX_TIMEOUT_MS);
  const responseLimit = boundedInteger(maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES, 1024, 16 * 1024 * 1024);
  return async ({ endpoint, model, payload }) => {
    const url = makeUrl(endpoint, '/v1/audio/transcriptions', ['http:', 'https:']);
    assertLocalEndpoint(url, 'whisper_endpoint_must_be_loopback');
    const selectedModel = model || payload.model;
    if (typeof selectedModel !== 'string' || !selectedModel.trim()) throw new Error('provider_model_required');
    if (!(Buffer.isBuffer(payload.audio) || payload.audio instanceof Uint8Array || payload.audio instanceof Blob)) {
      throw new Error('provider_audio_required');
    }
    const form = new FormData();
    const audioBlob = payload.audio instanceof Blob ? payload.audio :
      new Blob([payload.audio], { type: payload.mimeType || 'audio/wav' });
    form.set('file', audioBlob, payload.filename || 'audio.wav');
    form.set('model', selectedModel);
    if (typeof payload.language === 'string' && payload.language.trim()) form.set('language', payload.language);
    return requestJson(fetchImpl, url, {
      method: 'POST', body: form, redirect: 'manual'
    }, responseLimit, timeout);
  };
}

function createLlamaCppAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}
function createOpenAICompatibleLocalAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}

// These runtimes expose the OpenAI chat-completions contract when configured
// with their local API server. They deliberately inherit the loopback-only,
// no-credential policy of createLocalOpenAICompatibleAdapter.
function createLMStudioAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}
function createLocalAIAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}
function createVllmAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}
function createSGLangAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}
function createLemonadeAdapter(options) {
  return createLocalOpenAICompatibleAdapter(options);
}

module.exports = { createOllamaAdapter, createOllamaEmbeddingsAdapter, createWhisperTranscriptionAdapter, createLlamaCppAdapter, createOpenAICompatibleLocalAdapter, createLocalOpenAICompatibleAdapter, createLocalOpenAICompatibleEmbeddingsAdapter, createOpenAICompatibleAdapter, createLMStudioAdapter, createLocalAIAdapter, createVllmAdapter, createSGLangAdapter, createLemonadeAdapter };
