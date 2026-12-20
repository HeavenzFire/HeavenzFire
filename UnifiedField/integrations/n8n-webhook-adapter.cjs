'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const ROUTE = '/webhook/heavenzfire/tasks';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_INTENT_CHARS = 2000;

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(body));
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function validateEvent(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return 'event_must_be_object';
  const allowed = new Set(['schema', 'event_id', 'idempotency_key', 'task']);
  if (Object.keys(event).some(key => !allowed.has(key))) return 'event_contains_unknown_fields';
  if (event.schema !== 'heavenzfire.n8n-event.v1') return 'unsupported_event_schema';
  if (typeof event.event_id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(event.event_id)) return 'invalid_event_id';
  if (typeof event.idempotency_key !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(event.idempotency_key)) return 'invalid_idempotency_key';
  if (!event.task || typeof event.task !== 'object' || Array.isArray(event.task)) return 'task_must_be_object';
  const taskKeys = new Set(['intent', 'source', 'budget', 'risk_class', 'scope']);
  if (Object.keys(event.task).some(key => !taskKeys.has(key))) return 'task_contains_unknown_fields';
  if (typeof event.task.intent !== 'string' || !event.task.intent.trim() || event.task.intent.length > MAX_INTENT_CHARS) return 'invalid_task_intent';
  if (event.task.source !== undefined && (typeof event.task.source !== 'string' || event.task.source.length > 128)) return 'invalid_task_source';
  if (event.task.risk_class !== undefined && !['LOW', 'MEDIUM', 'HIGH'].includes(event.task.risk_class)) return 'invalid_risk_class';
  if (event.task.scope !== undefined && (!Array.isArray(event.task.scope) || event.task.scope.length > 20 ||
      event.task.scope.some(item => typeof item !== 'string' || !item.trim() || item.length > 200 ||
        path.isAbsolute(item) || /^[A-Za-z]:/.test(item) || item.charCodeAt(0) === 92 || item.split(/[\\/]/).includes('..')))) return 'invalid_task_scope';
  const budget = event.task.budget;
  if (budget !== undefined) {
    if (!budget || typeof budget !== 'object' || Array.isArray(budget)) return 'invalid_task_budget';
    if (Object.keys(budget).some(key => !['tokens', 'time_ms', 'retries'].includes(key))) return 'task_budget_contains_unknown_fields';
    if (budget.tokens !== undefined && (!Number.isSafeInteger(budget.tokens) || budget.tokens < 1 || budget.tokens > 10000)) return 'invalid_token_budget';
    if (budget.time_ms !== undefined && (!Number.isSafeInteger(budget.time_ms) || budget.time_ms < 1000 || budget.time_ms > 300000)) return 'invalid_time_budget';
    if (budget.retries !== undefined && (!Number.isSafeInteger(budget.retries) || budget.retries < 0 || budget.retries > 3)) return 'invalid_retry_budget';
  }
  return null;
}

function readJson(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(Object.assign(new Error('request_body_too_large'), { statusCode: 413 }));
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : null);
      } catch {
        reject(Object.assign(new Error('invalid_json'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// Durable, single-host idempotency. O_EXCL reserves an event key atomically.
// Corrupt or partially written records fail closed; this store is not a
// distributed lock and must not be shared over an untrusted network filesystem.
function createFileIdempotencyStore(directory) {
  if (typeof directory !== 'string' || !directory.trim()) throw new TypeError('idempotency_directory_required');
  const root = path.resolve(directory);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(root);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('idempotency_directory_must_be_non_symlink_directory');
  const canonicalRoot = fs.realpathSync(root);
  if (canonicalRoot !== root) throw new Error('idempotency_directory_must_be_canonical');

  function fileFor(key) {
    return path.join(canonicalRoot, sha256(key) + '.json');
  }

  function readRecord(file) {
    let record;
    try { record = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { throw new Error('idempotency_record_corrupt_fail_closed'); }
    if (!record || typeof record !== 'object' || !['reserved', 'accepted', 'failed'].includes(record.status) ||
        typeof record.payload_hash !== 'string') throw new Error('idempotency_record_invalid_fail_closed');
    return record;
  }

  function writeRecord(file, record, exclusive) {
    const flags = exclusive ? 'wx' : 'w';
    const fd = fs.openSync(file, flags, 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(record), 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
  }

  return Object.freeze({
    reserve(key, payloadHash, eventId) {
      const file = fileFor(key);
      const record = { schema: 'heavenzfire.idempotency-record.v1', event_id: eventId, payload_hash: payloadHash, status: 'reserved' };
      try {
        writeRecord(file, record, true);
        return { outcome: 'new', record };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = readRecord(file);
        if (existing.payload_hash !== payloadHash) return { outcome: 'conflict', record: existing };
        return { outcome: 'duplicate', record: existing };
      }
    },
    setStatus(key, payloadHash, status, metadata = {}) {
      if (!['accepted', 'failed'].includes(status)) throw new Error('invalid_idempotency_status');
      const file = fileFor(key);
      const existing = readRecord(file);
      if (existing.payload_hash !== payloadHash) throw new Error('idempotency_payload_mismatch');
      if (existing.status === 'accepted' && status !== 'accepted') throw new Error('accepted_event_is_immutable');
      const temp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
      const next = Object.assign({}, existing, metadata && typeof metadata === 'object' ? metadata : {}, { status });
      try {
        writeRecord(temp, next, true);
        fs.renameSync(temp, file);
      } finally {
        try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
      }
      return next;
    }
  });
}

function createN8nWebhookAdapter(options = {}) {
  const token = options.token || process.env.HEAVENZFIRE_N8N_WEBHOOK_TOKEN;
  if (typeof token !== 'string' || token.length < 32) throw new Error('webhook_token_must_be_at_least_32_characters');
  if (!options.idempotencyStore || typeof options.idempotencyStore.reserve !== 'function' ||
      typeof options.idempotencyStore.setStatus !== 'function') throw new TypeError('durable_idempotency_store_required');
  if (typeof options.onTask !== 'function') throw new TypeError('onTask_callback_required');

  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  let logicalTick = Number.isSafeInteger(options.initialLogicalTick) && options.initialLogicalTick >= 0 ? options.initialLogicalTick : 0;

  async function handle(req, res) {
    if (req.method !== 'POST' || req.url !== ROUTE) return json(res, 404, { ok: false, error: 'not_found' });
    const auth = req.headers.authorization || '';
    const supplied = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!safeEqual(supplied, token)) return json(res, 401, { ok: false, error: 'unauthorized' });
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return json(res, 415, { ok: false, error: 'application_json_required' });
    }

    let event;
    try { event = await readJson(req, options.maxBodyBytes || MAX_BODY_BYTES); }
    catch (error) { return json(res, error.statusCode || 400, { ok: false, error: error.message || 'invalid_request' }); }

    const invalid = validateEvent(event);
    if (invalid) return json(res, 400, { ok: false, error: invalid });

    const payloadHash = sha256(canonicalJson(event));
    let reservation;
    try { reservation = options.idempotencyStore.reserve(event.idempotency_key, payloadHash, event.event_id); }
    catch { return json(res, 503, { ok: false, error: 'idempotency_store_unavailable' }); }

    if (reservation.outcome === 'conflict') return json(res, 409, { ok: false, error: 'idempotency_key_payload_conflict' });
    if (reservation.outcome === 'duplicate') {
      if (reservation.record.status === 'accepted') return json(res, 200, { ok: true, duplicate: true, task_id: reservation.record.journal_task_id || ('task-' + sha256(event.idempotency_key).slice(0, 24)), packet_task_id: 'task-' + sha256(event.idempotency_key).slice(0, 24) });
      return json(res, 409, { ok: false, duplicate: true, error: 'event_requires_reconciliation', previous_status: reservation.record.status });
    }

    const packet = Object.freeze({
      schema: 'heavenzfire.packet.v1',
      task_id: 'task-' + sha256(event.idempotency_key).slice(0, 24),
      packet_id: 'packet-' + sha256(event.event_id + ':' + payloadHash).slice(0, 24),
      agent_id: 'adapter-n8n',
      run_id: 'n8n-' + sha256(event.event_id).slice(0, 20),
      logical_tick: typeof options.nextLogicalTick === 'function'
        ? options.nextLogicalTick()
        : ++logicalTick,
      phase: 'INGEST',
      intent: event.task.intent.trim(),
      risk_class: event.task.risk_class || 'MEDIUM',
      scope: event.task.scope || [],
      input_hashes: ['sha256:' + payloadHash],
      dependencies: [],
      budget: Object.assign({ tokens: 2000, time_ms: 30000, retries: 0 }, event.task.budget || {}),
      status: 'RECEIVED',
      provenance: {
        source: 'n8n',
        event_id: event.event_id,
        idempotency_key: event.idempotency_key,
        source_label: event.task.source || 'n8n-workflow',
        received_at: now(),
        adapter_version: '0.1.0'
      }
    });

    try {
      const handoff = await options.onTask(packet);
      const journalTaskId = handoff && handoff.task && typeof handoff.task.task_id === 'string' ? handoff.task.task_id : packet.task_id;
      options.idempotencyStore.setStatus(event.idempotency_key, payloadHash, 'accepted', { journal_task_id: journalTaskId });
      return json(res, 202, { ok: true, accepted: true, task_id: journalTaskId, packet_task_id: packet.task_id, packet_id: packet.packet_id, payload_hash: payloadHash });
    } catch {
      try { options.idempotencyStore.setStatus(event.idempotency_key, payloadHash, 'failed'); } catch {}
      return json(res, 503, { ok: false, error: 'task_handoff_failed', retry: 'operator_reconciliation_required' });
    }
  }

  function createServer() {
    return http.createServer((req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) json(res, 500, { ok: false, error: 'internal_error' });
        else res.destroy();
      });
    });
  }

  return Object.freeze({ handle, createServer, route: ROUTE });
}

function startN8nWebhookServer(options = {}) {
  const host = options.host || '127.0.0.1';
  if (host !== '127.0.0.1' && host !== '::1' && !(options.allowRemoteBinding === true && options.trustedProxyOnly === true)) {
    throw new Error('remote_binding_requires_explicit_trusted_proxy_approval');
  }
  const adapter = createN8nWebhookAdapter(options);
  const server = adapter.createServer();
  const port = options.port === undefined ? 11821 : options.port;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('port_out_of_range');
  return new Promise((resolve, reject) => {
    const onError = error => { server.removeListener('listening', onListening); reject(error); };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve({ server, address: server.address(), close: () => new Promise((yes, no) => server.close(error => error ? no(error) : yes())) });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

module.exports = {
  ROUTE,
  MAX_BODY_BYTES,
  validateEvent,
  canonicalJson,
  createFileIdempotencyStore,
  createN8nWebhookAdapter,
  startN8nWebhookServer
};
