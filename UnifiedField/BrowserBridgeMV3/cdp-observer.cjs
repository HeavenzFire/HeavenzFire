'use strict';
const fs = require('node:fs/promises');
const http = require('node:http');
const { URL } = require('node:url');
const crypto = require('node:crypto');
const WebSocket = require('ws');
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const MAX_TARGETS = 40;
const MAX_RECORD_BYTES = 65536;
const MAX_BATCH_BYTES = 2000000;
function originOf(value) { try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) ? u.origin : null; } catch { return null; } }
function assertLoopbackHttp(value) {
  const u = new URL(value);
  if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname) || u.username || u.password || u.search || u.hash) throw new Error('CDP endpoint must be plain HTTP on loopback without credentials, query or fragment.');
  return u;
}
function getJson(endpoint) {
  const u = assertLoopbackHttp(endpoint);
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: u.hostname, port: u.port || 80, path: u.pathname, timeout: 3000, headers: { accept: 'application/json' } }, res => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('CDP discovery HTTP ' + res.statusCode)); return; }
      let body = ''; res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; if (body.length > 262144) req.destroy(new Error('CDP discovery response too large')); });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('Invalid CDP discovery JSON.')); } });
    });
    req.on('timeout', () => req.destroy(new Error('CDP discovery timed out.'))); req.on('error', reject);
  });
}
class CDPClient {
  constructor(socket) {
    this.socket = socket; this.nextId = 1; this.pending = new Map(); this.listeners = new Set();
    socket.on('message', raw => {
      let message; try { message = JSON.parse(raw.toString()); } catch { return; }
      if (message.id && this.pending.has(message.id)) {
        const p = this.pending.get(message.id); this.pending.delete(message.id); clearTimeout(p.timer);
        if (message.error) p.reject(new Error('CDP ' + message.error.code + ': ' + message.error.message)); else p.resolve(message.result || {});
      } else if (message.method) for (const listener of this.listeners) listener(message);
    });
    socket.on('close', () => { for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('CDP socket closed.')); } this.pending.clear(); });
  }
  static async connect(webSocketUrl) {
    const u = new URL(webSocketUrl);
    if (u.protocol !== 'ws:' || !LOOPBACK.has(u.hostname) || u.username || u.password) throw new Error('CDP websocket must be uncredentialed loopback ws://.');
    const socket = new WebSocket(webSocketUrl, { handshakeTimeout: 3000, maxPayload: 1048576 });
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    return new CDPClient(socket);
  }
  onEvent(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP command timed out: ' + method)); }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      const message = { id, method, params }; if (sessionId) message.sessionId = sessionId;
      this.socket.send(JSON.stringify(message), error => { if (error && this.pending.has(id)) { clearTimeout(timer); this.pending.delete(id); reject(error); } });
    });
  }
  close() { if (this.socket.readyState === WebSocket.OPEN) this.socket.close(1000, 'snapshot complete'); }
}
function keyPathShape(value) {
  if (!value || typeof value !== 'object') return { type: 'unknown' };
  const out = { type: String(value.type || 'unknown') };
  if (typeof value.string === 'string') out.value = value.string.slice(0, 256);
  if (Array.isArray(value.array)) out.value = value.array.filter(x => typeof x === 'string').slice(0, 32);
  return out;
}
function schemaOnly(database) {
  return { name: String(database.name || '').slice(0, 128), version: Number.isFinite(database.version) ? database.version : 0,
    stores: (database.objectStores || []).slice(0, 100).map(store => ({ name: String(store.name || '').slice(0, 128),
      keyPath: keyPathShape(store.keyPath), autoIncrement: Boolean(store.autoIncrement),
      indexes: (store.indexes || []).slice(0, 100).map(index => ({ name: String(index.name || '').slice(0, 128),
        keyPath: keyPathShape(index.keyPath), unique: Boolean(index.unique), multiEntry: Boolean(index.multiEntry) })) })) };
}
function frameOrigins(tree, output = new Set()) {
  if (!tree) return output;
  const origin = originOf(tree.frame && tree.frame.url); if (origin) output.add(origin);
  for (const child of tree.childFrames || []) frameOrigins(child, output);
  return output;
}
function boundRecord(record) {
  if (Buffer.byteLength(JSON.stringify(record), 'utf8') <= MAX_RECORD_BYTES) return record;
  return {
    schema: 'heavenzfire.browser-evidence.v1',
    observed_at: record.observed_at,
    target_id_sha256: record.target_id_sha256,
    origin: record.origin,
    observation_error: 'target_snapshot_too_large'
  };
}
async function collectSnapshot({ endpoint = 'http://127.0.0.1:9222/json/version', maxTargets = 20 } = {}) {
  if (!Number.isInteger(maxTargets) || maxTargets < 1 || maxTargets > MAX_TARGETS) throw new Error('maxTargets must be 1..40.');
  const version = await getJson(endpoint);
  if (typeof version.webSocketDebuggerUrl !== 'string') throw new Error('CDP websocket URL missing.');
  const cdp = await CDPClient.connect(version.webSocketDebuggerUrl), records = [];
  let totalBytes = 0;
  const append = input => {
    const record = boundRecord(input);
    const bytes = Buffer.byteLength(JSON.stringify(record), 'utf8') + 1;
    if (totalBytes + bytes > MAX_BATCH_BYTES) throw new Error('CDP snapshot batch exceeds the 2 MB ingestion limit.');
    records.push(record);
    totalBytes += bytes;
  };
  try {
    const { targetInfos = [] } = await cdp.send('Target.getTargets');
    const pages = targetInfos.filter(t => t.type === 'page' && originOf(t.url)).slice(0, maxTargets);
    const workerOrigins = [...new Set(targetInfos.filter(t => t.type === 'service_worker').map(t => originOf(t.url)).filter(Boolean))].sort();
    for (const target of pages) {
      let sessionId, record;
      try {
        ({ sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true }));
        await cdp.send('Page.enable', {}, sessionId);
        await cdp.send('IndexedDB.enable', {}, sessionId);
        const frame = await cdp.send('Page.getFrameTree', {}, sessionId), origin = originOf(target.url);
        const [quota, dbNames] = await Promise.all([
          cdp.send('Storage.getUsageAndQuota', { origin }, sessionId).catch(() => ({})),
          cdp.send('IndexedDB.requestDatabaseNames', { securityOrigin: origin }, sessionId).catch(() => ({ databaseNames: [] }))
        ]);
        const databases = [];
        for (const name of (dbNames.databaseNames || []).slice(0, 50)) {
          try {
            const result = await cdp.send('IndexedDB.requestDatabase', { securityOrigin: origin, databaseName: name }, sessionId);
            if (result.databaseWithObjectStores) databases.push(schemaOnly(result.databaseWithObjectStores));
          } catch { /* Database may disappear during snapshot. */ }
        }
        record = {
          schema: 'heavenzfire.browser-evidence.v1',
          observed_at: new Date().toISOString(),
          target_id_sha256: crypto.createHash('sha256').update(target.targetId).digest('hex'),
          origin,
          frame_origins: [...frameOrigins(frame.frameTree)].sort(),
          storage_usage_bytes: Number.isFinite(quota.usage) ? Math.max(0, Math.floor(quota.usage)) : null,
          storage_quota_bytes: Number.isFinite(quota.quota) ? Math.max(0, Math.floor(quota.quota)) : null,
          indexeddb: databases,
          service_worker_origins: workerOrigins
        };
      } catch {
        record = {
          schema: 'heavenzfire.browser-evidence.v1',
          observed_at: new Date().toISOString(),
          target_id_sha256: crypto.createHash('sha256').update(target.targetId).digest('hex'),
          origin: originOf(target.url),
          observation_error: 'target_snapshot_failed'
        };
      } finally {
        if (sessionId) await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      }
      append(record);
    }
  } finally { cdp.close(); }
  return records;
}
function serializeRecords(records) {
  const bounded = records.map(boundRecord);
  const output = bounded.map(record => JSON.stringify(record)).join('\n') + (bounded.length ? '\n' : '');
  if (Buffer.byteLength(output, 'utf8') > MAX_BATCH_BYTES) throw new Error('CDP snapshot batch exceeds the 2 MB ingestion limit.');
  return output;
}
async function main(argv) {
  const endpointArg = argv.indexOf('--endpoint'), outputArg = argv.indexOf('--output'), maxArg = argv.indexOf('--max-targets');
  const endpoint = endpointArg >= 0 ? argv[endpointArg + 1] : 'http://127.0.0.1:9222/json/version';
  const output = outputArg >= 0 ? argv[outputArg + 1] : null, maxTargets = maxArg >= 0 ? Number(argv[maxArg + 1]) : 20;
  if (argv.includes('--help')) { process.stdout.write('Usage: node cdp-observer.cjs [--endpoint http://127.0.0.1:9222/json/version] [--output evidence.jsonl] [--max-targets 1..40]\n'); return; }
  const records = await collectSnapshot({ endpoint, maxTargets }), lines = serializeRecords(records);
  if (!output) process.stdout.write(lines);
  else { const handle = await fs.open(output, 'wx', 0o600); try { await handle.writeFile(lines, 'utf8'); } finally { await handle.close(); } }
  process.stderr.write('CDP snapshot complete: ' + records.length + ' page target(s); schema-only, no page values.\n');
}
if (require.main === module) main(process.argv.slice(2)).catch(error => { process.stderr.write(String(error.message || error) + '\n'); process.exitCode = 1; });
module.exports = { collectSnapshot, schemaOnly, frameOrigins, originOf, assertLoopbackHttp, serializeRecords, CDPClient, boundRecord, MAX_RECORD_BYTES, MAX_BATCH_BYTES };
