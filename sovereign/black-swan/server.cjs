'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const VERSION = '0.1.0';
const MAX_BODY = 64 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function isLoopbackHost(hostname) { return LOOPBACK.has(String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase()); }
function parseAllowlist(raw) { return new Set(String(raw || '').split(',').map(x => x.trim()).filter(Boolean).map(x => new URL(x).origin)); }
function authorizeEgress(input, allowlist = new Set()) {
  let url; try { url = new URL(input); } catch { return { allowed: false, reason: 'invalid_url' }; }
  if (url.username || url.password) return { allowed: false, reason: 'embedded_credentials' };
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return { allowed: true, scope: 'loopback' };
  if (url.protocol === 'https:' && allowlist.has(url.origin)) return { allowed: true, scope: 'explicit_allowlist' };
  return { allowed: false, reason: 'egress_denied' };
}
function assertLoopbackBind(host) { if (!isLoopbackHost(host)) throw new Error('BLACK SWAN control plane must bind to loopback only'); }
function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (Buffer.byteLength(data) > MAX_BODY) { reject(Object.assign(new Error('body_too_large'), { status: 413 })); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(Object.assign(new Error('invalid_json'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(data);
}
async function boundedFetch(url, options = {}, allowlist = new Set()) {
  const decision = authorizeEgress(url, allowlist);
  if (!decision.allowed) throw Object.assign(new Error(decision.reason), { code: decision.reason });
  const { timeoutMs = 2500, ...fetchOptions } = options;
  const response = await fetch(url, { ...fetchOptions, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  if (response.status >= 300 && response.status < 400) throw new Error('redirect_rejected');
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > 4 * 1024 * 1024) { await response.body?.cancel(); throw new Error('response_too_large'); }
  const reader = response.body.getReader(); let size = 0; const chunks = [];
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('response_too_large'); }
    chunks.push(Buffer.from(part.value));
  }
  return { status: response.status, text: Buffer.concat(chunks).toString('utf8'), headers: response.headers };
}
class Ledger {
  constructor(file) { this.file = file; this.tail = Promise.resolve(); }
  async init() { await fsp.mkdir(path.dirname(this.file), { recursive: true }); if (!fs.existsSync(this.file)) await fsp.writeFile(this.file, '', { flag: 'wx' }); }
  async entries() { return (await fsp.readFile(this.file, 'utf8')).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  append(type, detail = {}) {
    const run = async () => {
      if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(type)) throw new Error('invalid_event_type');
      const rows = await this.entries(); const previous = rows.length ? rows[rows.length - 1].hash : '0'.repeat(64);
      const record = { sequence: rows.length + 1, at: new Date().toISOString(), type, detailDigest: sha256(canonical(detail)), previous };
      record.hash = sha256(canonical(record));
      const handle = await fsp.open(this.file, 'a'); try { await handle.writeFile(JSON.stringify(record) + os.EOL); await handle.sync(); } finally { await handle.close(); }
      return record;
    };
    const pending = this.tail.then(run, run); this.tail = pending.catch(() => {}); return pending;
  }
  async verify() {
    const rows = await this.entries(); let previous = '0'.repeat(64);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]; const { hash, ...payload } = row;
      if (row.sequence !== i + 1 || row.previous !== previous || sha256(canonical(payload)) !== hash) return { valid: false, checked: i, failedAt: i + 1 };
      previous = hash;
    }
    return { valid: true, checked: rows.length, head: previous };
  }
}
async function ensureIdentity(dir) {
  await fsp.mkdir(dir, { recursive: true });
  const privatePath = path.join(dir, 'identity-private.pem'), publicPath = path.join(dir, 'identity-public.pem'), metaPath = path.join(dir, 'identity.json');
  if (!fs.existsSync(privatePath)) {
    const pair = crypto.generateKeyPairSync('ed25519');
    await fsp.writeFile(privatePath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
    await fsp.writeFile(publicPath, pair.publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx' });
    await fsp.writeFile(metaPath, JSON.stringify({ schema: 'heavenzfire.identity.v1', id: crypto.randomUUID(), createdAt: new Date().toISOString(), publicKeyFingerprint: sha256(pair.publicKey.export({ type: 'spki', format: 'der' })) }, null, 2));
  }
  const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8')), publicKey = await fsp.readFile(publicPath, 'utf8');
  return { ...meta, publicKey };
}
function signBundle(bundle, privatePem) {
  return { bundle, signature: crypto.sign(null, Buffer.from(canonical(bundle)), crypto.createPrivateKey(privatePem)).toString('base64'), algorithm: 'Ed25519' };
}
function verifyBundle(envelope) {
  if (!envelope || envelope.algorithm !== 'Ed25519' || !envelope.bundle || !envelope.publicKey) return false;
  try { return crypto.verify(null, Buffer.from(canonical(envelope.bundle)), crypto.createPublicKey(envelope.publicKey), Buffer.from(envelope.signature, 'base64')); } catch { return false; }
}
function createServer(options = {}) {
  const host = options.host || process.env.HF_SWAN_HOST || '127.0.0.1'; assertLoopbackBind(host);
  const port = Number(options.port ?? process.env.HF_SWAN_PORT ?? 8765);
  const dataDir = options.dataDir || process.env.HF_SWAN_DATA_DIR || path.join(__dirname, 'data');
  const ollama = options.ollama || process.env.HF_SWAN_OLLAMA_URL || 'http://127.0.0.1:11434';
  const orchestrator = options.orchestrator || process.env.HF_SWAN_ORCHESTRATOR_URL || 'http://127.0.0.1:18797';
  const peerlink = options.peerlink || process.env.HF_SWAN_PEERLINK_URL || 'http://127.0.0.1:18990/health';
  const allowlist = options.allowlist || parseAllowlist(process.env.HF_SWAN_EGRESS_ALLOWLIST);
  const extensionId = options.extensionId || process.env.HF_SWAN_EXTENSION_ID || 'kdibjialfkpgkikfipippbapjllenfik';
  const ledger = new Ledger(path.join(dataDir, 'ledger', 'events.jsonl'));
  const memoryFile = path.join(dataDir, 'memory', 'memory.json'), identityDir = path.join(dataDir, 'identity');
  async function localProbe(url) {
    try { const r = await boundedFetch(url, { timeoutMs: 1800 }, allowlist); return { reachable: r.status >= 200 && r.status < 300, status: r.status }; }
    catch (e) { return { reachable: false, reason: e.code || e.message }; }
  }
  function originAllowed(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (origin === 'http://127.0.0.1:8765' || origin === 'http://localhost:8765') return true;
    if (extensionId && origin === 'chrome-extension://' + extensionId) return true;
    return false;
  }
  async function route(req, res) {
    if (!LOOPBACK.has(String(req.socket.remoteAddress || '').toLowerCase())) return send(res, 403, { error: 'loopback_only' });
    if (!originAllowed(req)) return send(res, 403, { error: 'origin_denied' });
    if (req.headers.origin) { res.setHeader('access-control-allow-origin', req.headers.origin); res.setHeader('vary', 'Origin'); }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'access-control-max-age': '300' }); return res.end(); }
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'black-swan-sovereign-instance', version: VERSION, bind: host, egress: 'default-deny', mode: 'offline-first' });
    if (req.method === 'GET' && url.pathname === '/api/v1/extension/handshake') return send(res, 200, { protocol: 'heavenzfire.sophia-bridge.v1', controlPlane: 'http://' + host + ':' + port, capabilities: ['health.read', 'runtime.read', 'chat.local', 'memory.export', 'ledger.verify'], writesRequireLocalApproval: true });
    if (req.method === 'GET' && url.pathname === '/api/v1/identity') {
      const identity = await ensureIdentity(identityDir);
      return send(res, 200, { schema: identity.schema, id: identity.id, publicKeyFingerprint: identity.publicKeyFingerprint, publicKey: identity.publicKey });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/ledger/verify') return send(res, 200, await ledger.verify());
    if (req.method === 'GET' && url.pathname === '/api/v1/memory/export') {
      const memory = fs.existsSync(memoryFile) ? JSON.parse(await fsp.readFile(memoryFile, 'utf8')) : { schema: 'heavenzfire.memory.v1', entries: [] };
      const bundle = { schema: 'heavenzfire.portable-memory.v1', exportedAt: new Date().toISOString(), memory, digest: sha256(canonical(memory)) };
      const privatePem = await fsp.readFile(path.join(identityDir, 'identity-private.pem'), 'utf8');
      return send(res, 200, { ...signBundle(bundle, privatePem), publicKey: (await ensureIdentity(identityDir)).publicKey });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/memory/import') {
      const body = await readJson(req);
      if (!verifyBundle(body.envelope)) return send(res, 400, { error: 'signature_invalid' });
      const bundle = body.envelope.bundle;
      if (!bundle.memory || bundle.schema !== 'heavenzfire.portable-memory.v1' || bundle.digest !== sha256(canonical(bundle.memory)) || bundle.memory.schema !== 'heavenzfire.memory.v1' || !Array.isArray(bundle.memory.entries)) return send(res, 400, { error: 'memory_schema_invalid' });
      await fsp.mkdir(path.dirname(memoryFile), { recursive: true }); const temp = memoryFile + '.tmp';
      await fsp.writeFile(temp, JSON.stringify(bundle.memory, null, 2), { flag: 'w' }); await fsp.rename(temp, memoryFile);
      await ledger.append('memory.imported', { digest: bundle.digest, count: bundle.memory.entries.length });
      return send(res, 200, { imported: true, count: bundle.memory.entries.length, digest: bundle.digest });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/runtime') {
      const [ollamaHealth, orchestratorHealth, peerlinkHealth] = await Promise.all([localProbe(ollama.replace(/\/$/, '') + '/api/tags'), localProbe(orchestrator.replace(/\/$/, '') + '/health'), localProbe(peerlink)]);
      let models = [];
      if (ollamaHealth.reachable) { try { const r = await boundedFetch(ollama.replace(/\/$/, '') + '/api/tags', { timeoutMs: 1800 }, allowlist); models = (JSON.parse(r.text).models || []).map(m => m.name).filter(Boolean); } catch {} }
      return send(res, 200, { offlineFirst: true, ollama: ollamaHealth, models, orchestrator: orchestratorHealth, peerlink: peerlinkHealth, peerlinkConfigured: Boolean(peerlink), peerlinkMode: peerlink ? 'configured-policy-gated' : 'disabled', egress: 'default-deny' });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/chat') {
      const body = await readJson(req);
      if (typeof body.model !== 'string' || typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 16000) return send(res, 400, { error: 'invalid_chat_request' });
      const inventory = await boundedFetch(ollama.replace(/\/$/, '') + '/api/tags', { timeoutMs: 2500 }, allowlist);
      const names = (JSON.parse(inventory.text).models || []).map(m => m.name);
      if (!names.includes(body.model)) return send(res, 400, { error: 'model_not_installed', available: names });
      const response = await boundedFetch(ollama.replace(/\/$/, '') + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: body.model, messages: [{ role: 'user', content: body.prompt }], stream: false }), timeoutMs: 120000 }, allowlist);
      if (response.status !== 200) return send(res, 502, { error: 'local_inference_failed', status: response.status });
      const result = JSON.parse(response.text);
      await ledger.append('inference.completed', { model: body.model, promptDigest: sha256(body.prompt), responseDigest: sha256(result.message?.content || '') });
      return send(res, 200, { model: body.model, response: result.message?.content || '', provider: 'ollama-local' });
    }
    if (req.method === 'POST' && url.pathname === '/api/v1/poll/run') {
      const results = await Promise.all([localProbe(ollama.replace(/\/$/, '') + '/api/tags'), localProbe(orchestrator.replace(/\/$/, '') + '/health'), localProbe(peerlink)]);
      await ledger.append('poll.completed', { services: ['ollama', 'orchestrator', 'peerlink'], reachable: results.map(x => x.reachable) });
      return send(res, 200, { services: { ollama: results[0], orchestrator: results[1], peerlink: results[2] }, egress: 'default-deny' });
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/peerlink/health') {
      if (!peerlink) return send(res, 503, { error: 'peerlink_disabled' });
      const decision = authorizeEgress(peerlink, allowlist);
      if (!decision.allowed) return send(res, 403, { error: 'peerlink_egress_denied', reason: decision.reason });
      const result = await boundedFetch(peerlink, { headers: process.env.HF_SWAN_PEERLINK_TOKEN ? { authorization: 'Bearer ' + process.env.HF_SWAN_PEERLINK_TOKEN } : {}, timeoutMs: 2500 }, allowlist);
      return send(res, result.status === 200 ? 200 : 502, { reachable: result.status === 200, status: result.status, scope: decision.scope });
    }
    return send(res, 404, { error: 'not_found' });
  }
  const server = http.createServer((req, res) => { route(req, res).catch(error => { if (!res.headersSent) send(res, error.status || 500, { error: error.message || 'internal_error' }); else res.destroy(); }); });
  async function start() {
    await ledger.init(); await ensureIdentity(identityDir); await fsp.mkdir(path.dirname(memoryFile), { recursive: true });
    if (!fs.existsSync(memoryFile)) await fsp.writeFile(memoryFile, JSON.stringify({ schema: 'heavenzfire.memory.v1', entries: [] }, null, 2), { flag: 'wx' });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    return server.address();
  }
  async function close() { await new Promise(resolve => server.close(resolve)); }
  return { server, start, close, ledger, config: { host, port, dataDir, ollama, orchestrator } };
}
if (require.main === module) {
  const app = createServer();
  app.start().then(address => process.stdout.write('BLACK SWAN listening on http://' + address.address + ':' + address.port + '\n')).catch(error => { process.stderr.write('BLACK SWAN startup failed: ' + error.message + '\n'); process.exitCode = 1; });
}
module.exports = { createServer, authorizeEgress, assertLoopbackBind, canonical, sha256, verifyBundle, signBundle, Ledger };