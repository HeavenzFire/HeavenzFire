'use strict';

const http = require('node:http');
const os = require('node:os');
const { assertLoopbackUrl, strictLocalOnly } = require('../EgressGateway/strict-local-policy.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HEAVENZFIRE_FABRIC_PORT || 11820);
const OLLAMA = String(process.env.HEAVENZFIRE_OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const LLAMACPP = String(process.env.HEAVENZFIRE_LLAMACPP_URL || 'http://127.0.0.1:11801').replace(/\/$/, '');
const MAX_BODY = 1024 * 1024;
const PROVIDER_TIMEOUT_MS = Math.max(5000, Math.min(Number(process.env.HEAVENZFIRE_FABRIC_TIMEOUT_MS || 240000), 300000));
if (strictLocalOnly()) {
  assertLoopbackUrl(OLLAMA, 'inference_fabric_ollama');
  assertLoopbackUrl(LLAMACPP, 'inference_fabric_llamacpp');
}
const DEFAULT_OLLAMA_MODEL = process.env.HEAVENZFIRE_FABRIC_DEFAULT_MODEL || 'qwen2.5:0.5b';
const LLAMACPP_MODEL = process.env.HEAVENZFIRE_FABRIC_LLAMACPP_MODEL || 'heavenzfire-qwen-0.5b';
const OLLAMA_NUM_CTX = Math.max(256, Math.min(Number(process.env.HEAVENZFIRE_FABRIC_OLLAMA_NUM_CTX || 512), 2048));
const OLLAMA_NUM_GPU = Math.max(0, Math.min(Number(process.env.HEAVENZFIRE_FABRIC_OLLAMA_NUM_GPU || 0), 64));

const aliases = Object.freeze({
  'heavenzfire-unified': { provider: 'ollama', model: DEFAULT_OLLAMA_MODEL },
  'heavenzfire-qwen-0.5b': { provider: 'ollama', model: 'qwen2.5:0.5b' },
  'heavenzfire-fast': { provider: 'llamacpp', model: LLAMACPP_MODEL }
});

function send(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': 'http://127.0.0.1:8800',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization'
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Request body exceeds 1 MiB'), { status: 413 }));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(Object.assign(new Error('Invalid JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function request(base, path, method = 'GET', body, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const raw = await response.text();
    let data;
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { data = { error: raw.slice(0, 2000) }; }
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function providerInventory() {
  const results = await Promise.allSettled([
    request(OLLAMA, '/api/tags', 'GET', undefined, 5000),
    request(LLAMACPP, '/v1/models', 'GET', undefined, 5000)
  ]);

  const ollamaResult = results[0].status === 'fulfilled' ? results[0].value : null;
  const llamaResult = results[1].status === 'fulfilled' ? results[1].value : null;
  const ollamaOk = Boolean(ollamaResult && ollamaResult.status === 200);
  const llamaOk = Boolean(llamaResult && llamaResult.status === 200);

  const models = [];
  if (ollamaOk) {
    for (const model of (ollamaResult.data.models || [])) {
      models.push({
        id: 'ollama/' + model.name,
        object: 'model',
        owned_by: 'ollama-local',
        provider: 'ollama',
        source_model: model.name,
        size: model.size || null
      });
    }
  }
  if (llamaOk) {
    for (const model of (llamaResult.data.data || [])) {
      models.push({
        id: 'llamacpp/' + model.id,
        object: 'model',
        owned_by: 'llama.cpp-local',
        provider: 'llamacpp',
        source_model: model.id
      });
    }
  }

  for (const [id, target] of Object.entries(aliases)) {
    const providerReady = target.provider === 'ollama' ? ollamaOk : llamaOk;
    const exists = target.provider === 'ollama'
      ? (ollamaOk && (ollamaResult.data.models || []).some(m => m.name === target.model))
      : (llamaOk && (llamaResult.data.data || []).some(m => m.id === target.model));
    if (providerReady && exists) {
      models.push({
        id,
        object: 'model',
        owned_by: 'heavenzfire-inference-fabric',
        provider: target.provider,
        source_model: target.model,
        alias: true
      });
    }
  }

  return {
    models,
    providers: {
      ollama: { ok: ollamaOk, url: OLLAMA, model_count: ollamaOk ? (ollamaResult.data.models || []).length : 0,
        error: ollamaOk ? null : (ollamaResult ? 'HTTP ' + ollamaResult.status : String(results[0].reason)) },
      llamacpp: { ok: llamaOk, url: LLAMACPP, model_count: llamaOk ? (llamaResult.data.data || []).length : 0,
        error: llamaOk ? null : (llamaResult ? 'HTTP ' + llamaResult.status : String(results[1].reason)) }
    }
  };
}

function resolveModel(name, inventory) {
  if (aliases[name]) return aliases[name];
  if (name.startsWith('ollama/')) return { provider: 'ollama', model: name.slice(7) };
  if (name.startsWith('llamacpp/')) return { provider: 'llamacpp', model: name.slice(9) };
  if (name === LLAMACPP_MODEL) return { provider: 'llamacpp', model: name };
  if (inventory.models.some(m => m.provider === 'ollama' && m.source_model === name)) {
    return { provider: 'ollama', model: name };
  }
  if (inventory.models.some(m => m.provider === 'llamacpp' && m.source_model === name)) {
    return { provider: 'llamacpp', model: name };
  }
  return null;
}

function normalizeMessages(messages) {
  return messages.map(message => ({
    role: ['system', 'user', 'assistant'].includes(message.role) ? message.role : 'user',
    content: typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '')
  }));
}

let inferenceQueue = Promise.resolve();
function enqueueInference(work) {
  const run = inferenceQueue.then(work, work);
  inferenceQueue = run.then(() => undefined, () => undefined);
  return run;
}
async function chatWithProvider(target, body) {
  const messages = normalizeMessages(body.messages);
  const maxTokens = Math.max(1, Math.min(Number(body.max_tokens || 512), 2048));
  const temperature = typeof body.temperature === 'number' ? body.temperature : 0.2;

  if (target.provider === 'ollama') {
    const result = await request(OLLAMA, '/api/chat', 'POST', {
      model: target.model,
      messages,
      stream: false,
      keep_alive: 0,
      format: body.response_format && body.response_format.type === 'json_object' ? 'json' : undefined,
      options: {
        num_predict: maxTokens,
        num_ctx: OLLAMA_NUM_CTX,
        num_gpu: OLLAMA_NUM_GPU,
        temperature
      }
    });
    if (result.status !== 200) {
      throw Object.assign(new Error('Ollama ' + target.model + ' returned HTTP ' + result.status + ': ' +
        JSON.stringify(result.data).slice(0, 1000)), { status: 502 });
    }
    return {
      provider: 'ollama',
      model: result.data.model || target.model,
      content: (result.data.message && result.data.message.content) || '',
      prompt_tokens: Number(result.data.prompt_eval_count) || 0,
      completion_tokens: Number(result.data.eval_count) || 0,
      done: Boolean(result.data.done)
    };
  }

  const result = await request(LLAMACPP, '/v1/chat/completions', 'POST', {
    model: target.model,
    messages,
    stream: false,
    max_tokens: maxTokens,
    temperature
  });
  if (result.status !== 200) {
    throw Object.assign(new Error('llama.cpp ' + target.model + ' returned HTTP ' + result.status + ': ' +
      JSON.stringify(result.data).slice(0, 1000)), { status: 502 });
  }
  const choice = (result.data.choices || [])[0] || {};
  return {
    provider: 'llamacpp',
    model: result.data.model || target.model,
    content: (choice.message && choice.message.content) || '',
    prompt_tokens: Number(result.data.usage && result.data.usage.prompt_tokens) || 0,
    completion_tokens: Number(result.data.usage && result.data.usage.completion_tokens) || 0,
    done: true
  };
}


async function streamChatWithProvider(target, body, req, res) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  const abort = () => { if (!res.writableEnded) controller.abort(); };
  req.on('aborted', abort);
  res.on('close', abort);
  const id = 'hf-fabric-' + Date.now();
  const created = Math.floor(Date.now() / 1000);
  let finishReason = 'stop';
  const write = async text => {
    if (res.destroyed) throw new Error('client_disconnected');
    if (!res.write(text)) await new Promise((resolve, reject) => {
      const drain = () => { cleanup(); resolve(); };
      const close = () => { cleanup(); reject(new Error('client_disconnected')); };
      const cleanup = () => { res.off('drain', drain); res.off('close', close); };
      res.once('drain', drain);
      res.once('close', close);
    });
  };
  const data = value => write('data: ' + JSON.stringify({
    id, object: 'chat.completion.chunk', created, model: body.model,
    choices: [{ index: 0, delta: value, finish_reason: null }]
  }) + '\\n\\n');
  const text = value => value ? data({ content: value }) : Promise.resolve();
  try {
    const messages = normalizeMessages(body.messages);
    const maxTokens = Math.max(1, Math.min(Number(body.max_tokens || 512), 2048));
    const temperature = typeof body.temperature === 'number' ? body.temperature : 0.2;
    const ollama = target.provider === 'ollama';
    const upstream = await fetch(
      ollama ? OLLAMA + '/api/chat' : LLAMACPP + '/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: ollama ? 'application/x-ndjson' : 'text/event-stream' },
        body: JSON.stringify(ollama
          ? { model: target.model, messages, stream: true, keep_alive: 0, options: { num_predict: maxTokens, num_ctx: OLLAMA_NUM_CTX, num_gpu: OLLAMA_NUM_GPU, temperature } }
          : { model: target.model, messages, stream: true, max_tokens: maxTokens, temperature }),
        signal: controller.signal
      }
    );
    if (!upstream.ok || !upstream.body) {
      const detail = (await upstream.text().catch(() => '')).slice(0, 800);
      throw Object.assign(new Error(target.provider + ' stream HTTP ' + upstream.status + (detail ? ': ' + detail : '')), { status: 502 });
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-store',
      'connection': 'keep-alive',
      'access-control-allow-origin': 'http://127.0.0.1:8800',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization',
      'x-accel-buffering': 'no'
    });
    await data({ role: 'assistant' });
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let dataLines = [];
    let totalBytes = 0;
    let finished = false;
    const handleOllama = async line => {
      if (!line.trim()) return;
      const item = JSON.parse(line);
      if (item.error) throw new Error(String(item.error).slice(0, 240));
      if (typeof item.message?.content === 'string') await text(item.message.content);
      if (item.done) {
        finished = true;
        finishReason = item.done_reason === 'length' ? 'length' : 'stop';
      }
    };
    const handleOpenAI = async raw => {
      const value = raw.trim();
      if (!value) return;
      if (value === '[DONE]') { finished = true; return; }
      const item = JSON.parse(value);
      if (item.error) throw new Error(String(item.error.message || item.error).slice(0, 240));
      const choice = (item.choices || [])[0] || {};
      if (typeof choice.delta?.content === 'string') await text(choice.delta.content);
      if (choice.finish_reason) { finishReason = choice.finish_reason; finished = true; }
    };
    while (!finished) {
      const part = await reader.read();
      if (part.done) break;
      totalBytes += part.value.byteLength;
      if (totalBytes > 8 * 1024 * 1024) throw new Error('inference_stream_limit_exceeded');
      buffer += decoder.decode(part.value, { stream: true });
      const lines = buffer.split('\\n');
      buffer = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\\r$/, '');
        if (ollama) await handleOllama(line);
        else if (!line) {
          if (dataLines.length) { await handleOpenAI(dataLines.join('\\n')); dataLines = []; }
        } else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        if (finished) break;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      if (ollama) await handleOllama(buffer);
      else if (buffer.startsWith('data:')) dataLines.push(buffer.slice(5).trimStart());
    }
    if (!ollama && dataLines.length && !finished) await handleOpenAI(dataLines.join('\\n'));
    await write('data: ' + JSON.stringify({
      id, object: 'chat.completion.chunk', created, model: body.model,
      choices: [{ index: 0, delta: {}, finish_reason: finishReason }]
    }) + '\\n\\n');
    await write('data: [DONE]\\n\\n');
    res.end();
  } catch (error) {
    if (!res.headersSent) throw error;
    if (controller.signal.aborted || res.destroyed) { if (!res.destroyed) res.destroy(); return; }
    try {
      await write('data: ' + JSON.stringify({ error: { message: String(error.message || 'provider_stream_failed').slice(0, 240) } }) + '\\n\\n');
      await write('data: [DONE]\\n\\n');
      res.end();
    } catch { res.destroy(); }
  } finally {
    clearTimeout(timer);
    req.off('aborted', abort);
    res.off('close', abort);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': 'http://127.0.0.1:8800',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization'
    });
    return res.end();
  }

  const path = new URL(req.url, 'http://' + HOST).pathname;
  try {
    if (req.method === 'GET' && path === '/health') {
      const inventory = await providerInventory();
      const readyCount = Object.values(inventory.providers).filter(p => p.ok).length;
      return send(res, readyCount ? 200 : 503, {
        ok: readyCount === 2,
        service: 'heavenzfire-inference-fabric',
        host: HOST,
        port: PORT,
        providers_ready: readyCount,
        providers: inventory.providers,
        models_available: inventory.models.length,
        policy: 'loopback-only; explicit model routing; FIFO-serialized provider inference requests; CPU-only Ollama by default with bounded context; no model-generated code execution',
        memory_policy: 'provider calls are serialized by a process-wide FIFO queue; Ollama keep_alive is zero to release model memory after each request'
      });
    }

    if (req.method === 'GET' && path === '/api/providers') {
      const inventory = await providerInventory();
      return send(res, 200, inventory.providers);
    }

    if (req.method === 'GET' && path === '/v1/models') {
      const inventory = await providerInventory();
      return send(res, 200, {
        object: 'list',
        data: inventory.models,
        heavenzfire: {
          service: 'heavenzfire-inference-fabric',
          providers: inventory.providers,
          aliases: Object.keys(aliases)
        }
      });
    }

    if (req.method === 'POST' && path === '/v1/chat/completions') {
      const body = await readBody(req);
      if (typeof body.model !== 'string' || !body.model.trim()) {
        return send(res, 400, { error: { message: 'model is required', type: 'invalid_request_error' } });
      }
      if (!Array.isArray(body.messages) || !body.messages.length) {
        return send(res, 400, { error: { message: 'messages must be a non-empty array', type: 'invalid_request_error' } });
      }

      const inventory = await providerInventory();
      const target = resolveModel(body.model, inventory);
      if (!target) {
        return send(res, 404, {
          error: {
            message: 'Unknown or unavailable model: ' + body.model,
            type: 'model_not_found',
            available_models: inventory.models.map(m => m.id)
          }
        });
      }

      if (body.stream === true) {
        await enqueueInference(() => streamChatWithProvider(target, body, req, res));
        return;
      }
      const result = await enqueueInference(() => chatWithProvider(target, body));
      const totalTokens = result.prompt_tokens + result.completion_tokens;
      return send(res, 200, {
        id: 'hf-fabric-' + Date.now(),
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: body.model,
        choices: [{
          index: 0,
          message: { role: 'assistant', content: result.content },
          finish_reason: 'stop'
        }],
        usage: {
          prompt_tokens: result.prompt_tokens,
          completion_tokens: result.completion_tokens,
          total_tokens: totalTokens
        },
        heavenzfire: {
          provider: result.provider,
          source_model: result.model,
          provider_done: result.done,
          routing: 'explicit'
        }
      });
    }

    return send(res, 404, { error: { message: 'Not found', type: 'not_found' } });
  } catch (error) {
    if (res.headersSent) {
      if (!res.writableEnded && !res.destroyed) res.destroy();
      return;
    }
    const status = error.status || (error.name === 'AbortError' ? 504 : 502);
    return send(res, status, {
      error: {
        message: error.name === 'AbortError' ? 'Inference provider timed out' : (error.message || 'Inference fabric error'),
        type: 'provider_error'
      }
    });
  }
});

server.on('clientError', (_, socket) => socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'));
server.listen(PORT, HOST, () => {
  console.log(JSON.stringify({
    event: 'listening',
    service: 'heavenzfire-inference-fabric',
    host: HOST,
    port: PORT,
    providers: ['ollama', 'llamacpp'],
    aliases
  }));
});

