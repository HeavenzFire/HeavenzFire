'use strict';

const http = require('node:http');
const os = require('node:os');
const { assertLoopbackUrl, strictLocalOnly } = require('../EgressGateway/strict-local-policy.cjs');
const { createDiffusionProvider } = require('./diffusion-provider.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HEAVENZFIRE_FABRIC_PORT || 11820);
const OLLAMA = String(process.env.HEAVENZFIRE_OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const LLAMACPP = String(process.env.HEAVENZFIRE_LLAMACPP_URL || 'http://127.0.0.1:11801').replace(/\/$/, '');
const DIFFUSION = createDiffusionProvider();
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
      const diffusionHealth = await DIFFUSION.health().catch(error => ({ status: 0, data: { error: String(error) } }));
      const diffusionOk = diffusionHealth.status === 200 && diffusionHealth.data.ok === true;
      return send(res, readyCount ? 200 : 503, {
        ok: readyCount === 2,
        service: 'heavenzfire-inference-fabric',
        host: HOST,
        port: PORT,
        providers_ready: readyCount,
        providers: {
          ...inventory.providers,
          diffusion: {
            ok: diffusionOk,
            url: DIFFUSION.url,
            providers_available: diffusionHealth.data.providers_available || 0,
            error: diffusionOk ? null : (diffusionHealth.data.error || diffusionHealth.data.message || 'diffusion mesh unavailable')
          }
        },
        diffusion_ready: diffusionOk,
        models_available: inventory.models.length,
        policy: 'loopback-only; explicit model routing; FIFO-serialized provider inference requests; CPU-only Ollama by default with bounded context; diffusion generation requires explicit execute=true; no model-generated code execution',
        memory_policy: 'provider calls are serialized by a process-wide FIFO queue; Ollama keep_alive is zero to release model memory after each request'
      });
    }

    if (req.method === 'GET' && path === '/api/providers') {
      const inventory = await providerInventory();
      const diffusionHealth = await DIFFUSION.health().catch(error => ({ status: 0, data: { error: String(error) } }));
      return send(res, 200, {
        ...inventory.providers,
        diffusion: {
          ok: diffusionHealth.status === 200 && diffusionHealth.data.ok === true,
          url: DIFFUSION.url,
          providers_available: diffusionHealth.data.providers_available || 0,
          error: diffusionHealth.status === 200 ? null : (diffusionHealth.data.error || 'diffusion mesh unavailable')
        }
      });
    }

    if (req.method === 'GET' && path === '/v1/models') {
      const inventory = await providerInventory();
      const diffusionModels = await DIFFUSION.models().catch(error => ({ status: 0, data: { error: String(error) } }));
      const diffusionRows = diffusionModels.status === 200 && Array.isArray(diffusionModels.data.data) ? diffusionModels.data.data : [];
      const diffusionAvailable = diffusionRows.some(model => model.available === true);
      return send(res, 200, {
        object: 'list',
        data: inventory.models,
        heavenzfire: {
          service: 'heavenzfire-inference-fabric',
          providers: inventory.providers,
          aliases: Object.keys(aliases),
          diffusion_provider_url: DIFFUSION.url,
          diffusion_models: diffusionRows,
          diffusion_status: diffusionAvailable ? 'available' : 'unavailable'
        }
      });
    }

    if (req.method === 'GET' && path === '/api/diffusion/models') {
      const result = await DIFFUSION.models();
      return send(res, result.status, result.data);
    }

    if (req.method === 'POST' && (path === '/v1/images/generations' || path === '/v1/videos/generations')) {
      const body = await readBody(req);
      const modality = path === '/v1/images/generations' ? 'image' : 'video';
      const result = await DIFFUSION.generate(modality, body);
      return send(res, result.status, result.data);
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
    providers: ['ollama', 'llamacpp', 'diffusion'],
    aliases
  }));
});

