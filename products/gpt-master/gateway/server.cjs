'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 11800;
const DEFAULT_FABRIC = 'http://127.0.0.1:11820';
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120000;

function isLoopback(address) {
  const value = String(address || '').toLowerCase();
  return value === '::1' || value === '::ffff:127.0.0.1' ||
    (net.isIP(value) === 4 && value.startsWith('127.'));
}

function validateFabricUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('fabric_url_invalid'); }
  if (url.origin !== DEFAULT_FABRIC || url.pathname !== '/' || url.username ||
      url.password || url.search || url.hash) throw new Error('fabric_must_be_exact_loopback_11820');
  return url.origin;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        reject(Object.assign(new Error('request_body_too_large'), { status: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('request_json_invalid'), { status: 400 })); }
    });
    req.on('error', error => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

async function readBoundedResponse(response) {
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    throw new Error('fabric_redirect_blocked');
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) throw new Error('fabric_response_too_large');
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('fabric_response_too_large');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error('fabric_response_invalid_json'); }
  return payload;
}

function createGatewayServer({
  token = process.env.HF_GPT_MASTER_TOKEN,
  host = process.env.HF_GPT_MASTER_HOST || DEFAULT_HOST,
  port = Number(process.env.HF_GPT_MASTER_PORT || DEFAULT_PORT),
  fabricUrl = process.env.HF_GPT_MASTER_FABRIC_URL || DEFAULT_FABRIC,
  extensionOrigin = process.env.HF_GPT_MASTER_EXTENSION_ORIGIN || '',
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  if (typeof token !== 'string' || Buffer.byteLength(token, 'utf8') < 32 || token.length > 512) {
    throw new Error('HF_GPT_MASTER_TOKEN_must_be_at_least_32_bytes');
  }
  if (host !== DEFAULT_HOST) throw new Error('gateway_must_bind_to_127_0_0_1');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('gateway_port_invalid');
  const upstream = validateFabricUrl(fabricUrl);
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(extensionOrigin)) {
    throw new Error('HF_GPT_MASTER_EXTENSION_ORIGIN_must_be_configured');
  }
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch_implementation_required');

  function send(res, status, payload, corsOrigin = null) {
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'"
    };
    if (corsOrigin) {
      headers['access-control-allow-origin'] = corsOrigin;
      headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
      headers['access-control-allow-headers'] = 'authorization,content-type';
      headers.vary = 'Origin';
    }
    res.writeHead(status, headers);
    if (status === 204) return res.end();
    res.end(JSON.stringify(payload));
  }

  function authorize(req) {
    if (!isLoopback(req.socket.remoteAddress)) return { ok: false, status: 403, code: 'loopback_client_required', corsOrigin: null };
    const expectedHost = host + ':' + (server.address() && server.address().port || port);
    if (req.headers.host !== expectedHost) return { ok: false, status: 403, code: 'host_header_rejected', corsOrigin: null };
    const origin = req.headers.origin || '';
    if (origin && origin !== extensionOrigin) {
      return { ok: false, status: 403, code: 'extension_origin_rejected', corsOrigin: null };
    }
    const corsOrigin = origin === extensionOrigin ? origin : null;
    const authorization = req.headers.authorization || '';
    const match = /^Bearer ([A-Za-z0-9._~-]{32,512})$/.exec(authorization);
    if (!match || !safeEqual(match[1], token)) return { ok: false, status: 401, code: 'gateway_auth_required', corsOrigin };
    return { ok: true, corsOrigin };
  }

  async function upstreamRequest(path, method = 'GET', body = undefined) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(new URL(path, upstream), {
        method,
        headers: body === undefined ? { accept: 'application/json' } : {
          accept: 'application/json',
          'content-type': 'application/json'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal
      });
      const payload = await readBoundedResponse(response);
      return { status: response.status, payload };
    } finally {
      clearTimeout(timer);
    }
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    if (req.method === 'OPTIONS') {
      const expectedHost = host + ':' + (server.address() && server.address().port || port);
      const requestedMethod = req.headers['access-control-request-method'];
      const requestedHeaders = String(req.headers['access-control-request-headers'] || '')
        .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
      if (req.headers.host !== expectedHost || origin !== extensionOrigin ||
          !isLoopback(req.socket.remoteAddress) || !['GET', 'POST'].includes(requestedMethod) ||
          requestedHeaders.some(value => !['authorization', 'content-type'].includes(value))) {
        return send(res, 403, { error: { code: 'preflight_rejected' } });
      }
      return send(res, 204, {}, origin);
    }

    const auth = authorize(req);
    if (!auth.ok) return send(res, auth.status, { error: { code: auth.code } });

    try {
      const url = new URL(req.url, 'http://' + DEFAULT_HOST);
      if (req.method === 'GET' && url.pathname === '/health') {
        try {
          const upstreamHealth = await upstreamRequest('/health');
          const ready = upstreamHealth.status >= 200 && upstreamHealth.status < 300;
          return send(res, ready ? 200 : 503, {
            ok: ready,
            service: 'heavenzfire-ai-gateway',
            host,
            port: server.address() && server.address().port,
            upstream: {
              service: 'heavenzfire-inference-fabric',
              status: upstreamHealth.status,
              ok: ready,
              providers: upstreamHealth.payload.providers || null,
              models_available: Number(upstreamHealth.payload.models_available) || 0
            },
            security: { auth_required: true, authenticated: true, bind: 'loopback', origin_checked: Boolean(extensionOrigin) },
            routing: 'explicit-model-selection; no-provider-fallback'
          }, auth.corsOrigin);
        } catch (error) {
          return send(res, 503, {
            ok: false,
            service: 'heavenzfire-ai-gateway',
            security: { auth_required: true, authenticated: true, bind: 'loopback', origin_checked: Boolean(extensionOrigin) },
            upstream: { ok: false, error: error.name === 'AbortError' ? 'fabric_timeout' : 'fabric_unavailable' }
          }, auth.corsOrigin);
        }
      }

      if (req.method === 'GET' && url.pathname === '/v1/models') {
        const result = await upstreamRequest('/v1/models');
        return send(res, result.status, result.payload, auth.corsOrigin);
      }

      if (req.method === 'GET' && url.pathname === '/v1/providers') {
        const result = await upstreamRequest('/api/providers');
        return send(res, result.status, result.payload, auth.corsOrigin);
      }

      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        if (!/^application\\/json(?:\\s*;|$)/i.test(req.headers['content-type'] || '')) {
          return send(res, 415, { error: { code: 'content_type_must_be_application_json' } }, auth.corsOrigin);
        }
        const body = await readJson(req);
        if (typeof body.model !== 'string' || !body.model.trim() ||
            !Array.isArray(body.messages) || !body.messages.length ||
            body.messages.length > 128) {
          return send(res, 400, { error: { code: 'chat_request_invalid' } }, auth.corsOrigin);
        }
        if (body.stream === true) {
          return send(res, 400, { error: { code: 'streaming_not_yet_supported_by_local_fabric' } }, auth.corsOrigin);
        }
        for (const message of body.messages) {
          if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
              typeof message.content !== 'string' || message.content.length > 24000) {
            return send(res, 400, { error: { code: 'chat_message_invalid' } }, auth.corsOrigin);
          }
        }
        const requestBody = {
          model: body.model,
          messages: body.messages,
          stream: false,
          temperature: Number.isFinite(body.temperature) ? Math.max(0, Math.min(2, body.temperature)) : 0.2,
          max_tokens: Number.isFinite(body.max_tokens) ? Math.max(1, Math.min(8192, Math.floor(body.max_tokens))) : 1024
        };
        const result = await upstreamRequest('/v1/chat/completions', 'POST', requestBody);
        return send(res, result.status, result.payload, auth.corsOrigin);
      }

      return send(res, 404, { error: { code: 'route_not_found' } }, auth.corsOrigin);
    } catch (error) {
      const status = error.status || (error.name === 'AbortError' ? 504 : 502);
      return send(res, status, {
        error: { code: error.name === 'AbortError' ? 'fabric_timeout' : 'gateway_upstream_error' }
      }, auth.corsOrigin);
    }
  });

  return server;
}

if (require.main === module) {
  const server = createGatewayServer();
  server.listen(Number(process.env.HF_GPT_MASTER_PORT || DEFAULT_PORT), DEFAULT_HOST, () => {
    console.log(JSON.stringify({
      event: 'listening',
      service: 'heavenzfire-ai-gateway',
      host: DEFAULT_HOST,
      port: server.address().port,
      upstream: DEFAULT_FABRIC,
      auth_required: true
    }));
  });
}

module.exports = { createGatewayServer, validateFabricUrl, isLoopback };
