'use strict';
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');
const { createEngine } = require('./gtie-engine.cjs');
const { createAuditLedger } = require('./gtie-audit.cjs');

const HOST = '127.0.0.1';
const DEFAULT_PORT = 18798;
const DEFAULT_MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_MAX_INFER_CONCURRENCY = 1;

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}
function send(res, status, body, headers = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers
  });
  res.end(JSON.stringify(body));
}
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBytes) {
      req.resume();
      reject(Object.assign(new Error('body_too_large'), { status: 413 }));
      return;
    }
    let raw = '', size = 0, settled = false;
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        req.resume();
        reject(Object.assign(new Error('body_too_large'), { status: 413 }));
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (settled) return;
      try {
        const parsed = raw ? JSON.parse(raw) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw Object.assign(new Error('json_object_required'), { status: 400 });
        }
        resolve(parsed);
      } catch (error) {
        reject(error.status ? error : Object.assign(new Error('invalid_json'), { status: 400 }));
      }
    });
    req.on('error', error => { if (!settled) reject(error); });
  });
}
function createServer(options = {}) {
  const engine = options.engine || createEngine(options.engineOptions);
  const audit = options.audit || createAuditLedger(options.auditPath || path.join(__dirname, 'reports', 'route-audit.jsonl'));
  const maxBodyBytes = boundedInteger(options.maxBodyBytes, DEFAULT_MAX_BODY_BYTES, 1024, 1024 * 1024);
  const maxInferConcurrency = boundedInteger(options.maxInferConcurrency, DEFAULT_MAX_INFER_CONCURRENCY, 1, 4);
  let activeInferences = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://' + HOST);
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        const auditState = audit.verify();
        return send(res, auditState.valid ? 200 : 503, {
          ok: auditState.valid,
          service: 'heavenzfire-gtie',
          version: engine.version,
          host: HOST,
          port: server.address() && server.address().port,
          provider: 'ollama-local',
          model: engine.model,
          topologyNodes: engine.topology().length,
          inference: { active: activeInferences, limit: maxInferConcurrency },
          audit: auditState
        });
      }
      if (req.method === 'GET' && url.pathname === '/topology') {
        return send(res, 200, { algorithm: 'gtie-gyroid-torus-v1', nodes: engine.topology() });
      }
      if (req.method === 'POST' && url.pathname === '/route') {
        const body = await readBody(req, maxBodyBytes);
        if (typeof body.task !== 'string' || !body.task.trim() || body.task.length > 8192) {
          return send(res, 400, { ok: false, error: 'task_must_be_string_1_to_8192_chars' });
        }
        const decision = engine.route(body.task);
        const entry = audit.append({
          type: 'route', taskHash: decision.taskHash, lane: decision.lane, algorithm: decision.algorithm
        });
        return send(res, 200, { ...decision, audit: { sequence: entry.sequence, hash: entry.hash } });
      }
      if (req.method === 'POST' && url.pathname === '/infer') {
        if (activeInferences >= maxInferConcurrency) {
          req.resume();
          return send(res, 503, { ok: false, error: 'inference_busy', retryable: true }, { 'retry-after': '2' });
        }
        activeInferences++;
        try {
          const body = await readBody(req, maxBodyBytes);
          if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 12000) {
            return send(res, 400, { ok: false, error: 'prompt_must_be_string_1_to_12000_chars' });
          }
          if (body.system !== undefined && (typeof body.system !== 'string' || body.system.length > 4000)) {
            return send(res, 400, { ok: false, error: 'system_must_be_string_up_to_4000_chars' });
          }
          if (body.model !== undefined && (typeof body.model !== 'string' || !/^[a-zA-Z0-9._:/-]{1,128}$/.test(body.model))) {
            return send(res, 400, { ok: false, error: 'invalid_model_name' });
          }
          const result = await engine.infer(body);
          const entry = audit.append({
            type: 'inference', taskHash: result.route.taskHash, lane: result.lane, algorithm: result.route.algorithm
          });
          return send(res, 200, { ...result, audit: { sequence: entry.sequence, hash: entry.hash } });
        } finally {
          activeInferences--;
        }
      }
      return send(res, 404, { ok: false, error: 'not_found' });
    } catch (error) {
      const status = error.status || (error.name === 'AbortError' ? 504 :
        error instanceof TypeError ? 400 : String(error.message).startsWith('ollama_http_') ? 502 : 500);
      const code = error.name === 'AbortError' ? 'inference_timeout' :
        ['body_too_large', 'invalid_json', 'json_object_required'].includes(error.message) ? error.message :
        String(error.message).startsWith('ollama_http_') ? 'ollama_provider_error' :
        error.message === 'prompt_must_be_non_empty_string' ? 'invalid_prompt' : 'internal_error';
      return send(res, status, { ok: false, error: code });
    }
  });
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  return server;
}

if (require.main === module) {
  const port = boundedInteger(process.env.GTIE_PORT, DEFAULT_PORT, 1, 65535);
  const server = createServer({
    maxBodyBytes: process.env.GTIE_MAX_BODY_BYTES,
    maxInferConcurrency: process.env.GTIE_MAX_INFER_CONCURRENCY
  });
  server.listen(port, HOST, () => process.stdout.write(JSON.stringify({
    event: 'listening', service: 'heavenzfire-gtie', host: HOST,
    port: server.address().port, model: process.env.GTIE_OLLAMA_MODEL || 'gemma3:1b'
  }) + '\n'));
  server.on('error', error => {
    process.stderr.write('GTIE_SERVER_ERROR ' + error.message + '\n');
    process.exitCode = 1;
  });
  const shutdown = signal => {
    process.stdout.write('GTIE_SHUTDOWN ' + signal + '\n');
    server.close(error => { if (error) process.exitCode = 1; });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}
module.exports = { createServer, readBody };
