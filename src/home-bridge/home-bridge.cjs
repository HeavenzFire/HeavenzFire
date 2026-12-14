'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');

const SCHEMA = 'heavenzfire.home-bridge.v1';
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const SAFE_SERVICES = Object.freeze({
  light: ['turn_on', 'turn_off', 'toggle'], switch: ['turn_on', 'turn_off', 'toggle'],
  fan: ['turn_on', 'turn_off', 'toggle', 'set_percentage'],
  cover: ['open_cover', 'close_cover', 'stop_cover', 'set_cover_position'],
  climate: ['set_temperature', 'set_hvac_mode', 'turn_on', 'turn_off'],
  lock: ['lock', 'unlock'],
  media_player: ['turn_on', 'turn_off', 'volume_set', 'media_play_pause', 'media_stop'],
  input_boolean: ['turn_on', 'turn_off', 'toggle'], input_number: ['set_value']
});

function isLocalAddress(host) {
  const value = String(host || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (value === 'localhost') return true;
  const version = net.isIP(value);
  if (version === 4) {
    const p = value.split('.').map(Number);
    return p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || p[0] === 127;
  }
  if (version === 6) return value === '::1' || value.startsWith('fc') || value.startsWith('fd') || (value.startsWith('::ffff:') && isLocalAddress(value.slice(7)));
  return false;
}

function isLoopbackAddress(host) {
  const value = String(host || '').replace('[', '').replace(']', '').toLowerCase();
  if (value === 'localhost') return true;
  const version = net.isIP(value);
  if (version === 4) return value.split('.')[0] === '127';
  return version === 6 && (value === '::1' || (value.startsWith('::ffff:') && isLoopbackAddress(value.slice(7))));
}

function validateBaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError('baseUrl must be a valid local Home Assistant URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || !isLocalAddress(url.hostname) || (url.protocol === 'http:' && !isLoopbackAddress(url.hostname)) ||
      url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new TypeError('baseUrl must use HTTP(S), a literal private/loopback address, and no credentials or path');
  }
  return url.origin;
}

function plainObject(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError(field + ' must be a plain object');
  return value;
}

function normalizeField(spec, label) {
  plainObject(spec, label);
  if (!['string', 'number', 'integer', 'boolean', 'enum'].includes(spec.type)) throw new TypeError(label + ' has unsupported type');
  if (spec.type === 'enum' && (!Array.isArray(spec.values) || !spec.values.length || spec.values.length > 32 ||
      spec.values.some(v => typeof v !== 'string' || v.length > 80))) throw new TypeError(label + ' enum values are invalid');
  if (['number', 'integer'].includes(spec.type)) {
    for (const key of ['min', 'max']) if (spec[key] != null && (typeof spec[key] !== 'number' || !Number.isFinite(spec[key]))) throw new TypeError(label + ' ' + key + ' must be finite');
    if (spec.min != null && spec.max != null && spec.min > spec.max) throw new TypeError(label + ' min exceeds max');
  }
  if (spec.type === 'string' && spec.maxLength != null && (!Number.isInteger(spec.maxLength) || spec.maxLength < 1 || spec.maxLength > 512)) throw new TypeError(label + ' maxLength is invalid');
  return Object.freeze({ type: spec.type, required: spec.required === true, min: spec.min, max: spec.max,
    maxLength: spec.maxLength, values: spec.type === 'enum' ? Object.freeze(spec.values.slice()) : undefined });
}

function normalizeAllowlist(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 500) throw new TypeError('allowlist must contain between 1 and 500 devices');
  const seen = new Set();
  return new Map(entries.map((entry, index) => {
    plainObject(entry, 'allowlist[' + index + ']');
    const entityId = entry.entityId;
    if (typeof entityId !== 'string' || !ENTITY_ID.test(entityId)) throw new TypeError('invalid entityId');
    if (seen.has(entityId)) throw new TypeError('duplicate entityId: ' + entityId);
    seen.add(entityId);
    const domain = entityId.split('.')[0];
    const operations = entry.operations == null ? [] : entry.operations;
    if (!Array.isArray(operations) || operations.length > 24) throw new TypeError('operations must be an array of at most 24 items');
    const opMap = new Map();
    for (const op of operations) {
      plainObject(op, 'operation');
      if (typeof op.service !== 'string' || !/^[a-z][a-z0-9_]*$/.test(op.service) ||
          !SAFE_SERVICES[domain] || !SAFE_SERVICES[domain].includes(op.service)) throw new TypeError('service is not in the built-in safety catalogue for ' + domain);
      if (opMap.has(op.service)) throw new TypeError('duplicate operation: ' + op.service);
      const fields = plainObject(op.fields || {}, 'operation.fields');
      const fieldMap = new Map();
      for (const [name, spec] of Object.entries(fields)) {
        if (!/^[a-z][a-z0-9_]{0,63}$/.test(name) || ['entity_id', 'device_id', 'area_id', 'target'].includes(name)) throw new TypeError('reserved or invalid service-data field: ' + name);
        fieldMap.set(name, normalizeField(spec, 'field ' + name));
      }
      opMap.set(op.service, Object.freeze({ service: op.service, fields: fieldMap }));
    }
    const attributes = entry.readAttributes == null ? [] : entry.readAttributes;
    if (!Array.isArray(attributes) || attributes.length > 64 || attributes.some(x => typeof x !== 'string' || !/^[a-zA-Z0-9_]{1,80}$/.test(x))) throw new TypeError('readAttributes must be bounded attribute names');
    return [entityId, Object.freeze({ entityId, read: entry.read === true, readAttributes: Object.freeze([...new Set(attributes)]), operations: opMap })];
  }));
}

function validateServiceData(data, operation) {
  plainObject(data, 'serviceData');
  const input = data;
  for (const key of Object.keys(input)) if (!operation.fields.has(key)) throw new TypeError('service-data field is not allowlisted: ' + key);
  const output = Object.create(null);
  for (const [key, spec] of operation.fields) {
    const present = Object.prototype.hasOwnProperty.call(input, key);
    if (!present) { if (spec.required) throw new TypeError('required service-data field missing: ' + key); continue; }
    const value = input[key];
    const valid = spec.type === 'string' ? typeof value === 'string' && value.length <= (spec.maxLength || 256) :
      spec.type === 'number' ? typeof value === 'number' && Number.isFinite(value) :
      spec.type === 'integer' ? Number.isSafeInteger(value) :
      spec.type === 'boolean' ? typeof value === 'boolean' :
      spec.type === 'enum' ? typeof value === 'string' && spec.values.includes(value) : false;
    if (!valid) throw new TypeError('invalid value for service-data field: ' + key);
    if (typeof value === 'number' && ((spec.min != null && value < spec.min) || (spec.max != null && value > spec.max))) throw new RangeError('service-data field outside allowed range: ' + key);
    output[key] = value;
  }
  return output;
}

function errorCode(error) {
  return error && typeof error.code === 'string' && /^[A-Z0-9_]{1,48}$/.test(error.code) ? error.code : 'OPERATION_FAILED';
}

class AuditLog {
  constructor(filePath, clock) {
    this.filePath = path.resolve(filePath); this.clock = clock; this.handle = null;
    this.sequence = 0; this.previousHash = '0'.repeat(64); this.queue = Promise.resolve(); this.requestIds = new Set();
  }
  async open() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    try { const stat = await fs.lstat(this.filePath); if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('audit_path_not_regular_file'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    let contents = '';
    try { contents = await fs.readFile(this.filePath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (contents && !contents.endsWith('\n')) throw new Error('audit_log_truncated');
    for (const line of contents.split('\n').filter(Boolean)) {
      let record; try { record = JSON.parse(line); } catch { throw new Error('audit_log_invalid_json'); }
      const { hash, ...base } = record;
      const expected = crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex');
      if (record.seq !== this.sequence + 1 || record.prevHash !== this.previousHash || hash !== expected) throw new Error('audit_log_integrity_failure');
      this.sequence = record.seq; this.previousHash = hash;
      if (record.type === 'actuation.requested' && record.details && typeof record.details.requestId === 'string') this.requestIds.add(record.details.requestId);
    }
    this.handle = await fs.open(this.filePath, 'a', 0o600);
    return this;
  }
  append(type, details = {}) {
    const task = async () => {
      if (!this.handle) throw new Error('audit_log_not_open');
      const base = { seq: this.sequence + 1, at: this.clock(), type, details, prevHash: this.previousHash };
      const hash = crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex');
      await this.handle.writeFile(JSON.stringify({ ...base, hash }) + '\n', 'utf8');
      await this.handle.sync(); this.sequence = base.seq; this.previousHash = hash;
      return { seq: base.seq, hash };
    };
    const result = this.queue.then(task); this.queue = result; return result;
  }
  async verify() {
    await this.queue;
    const contents = await fs.readFile(this.filePath, 'utf8');
    let seq = 0; let previousHash = '0'.repeat(64);
    for (const line of contents.split('\n').filter(Boolean)) {
      const record = JSON.parse(line); const { hash, ...base } = record;
      const expected = crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex');
      if (record.seq !== seq + 1 || record.prevHash !== previousHash || hash !== expected) return { ok: false, records: seq, reason: 'integrity_mismatch' };
      seq = record.seq; previousHash = hash;
    }
    return { ok: true, records: seq, head: previousHash };
  }
  async close() { await this.queue; if (this.handle) { await this.handle.close(); this.handle = null; } }
}

async function createHomeBridge(options = {}) {
  const baseUrl = validateBaseUrl(options.baseUrl || 'http://127.0.0.1:8123');
  const token = options.token;
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096 || /[\r\n]/.test(token)) throw new TypeError('a Home Assistant long-lived access token is required in memory');
  const allowlist = normalizeAllowlist(options.allowlist);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation unavailable');
  const clock = options.clock || (() => new Date().toISOString());
  const now = options.now || Date.now;
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs >= 250 && options.timeoutMs <= 30000 ? options.timeoutMs : 5000;
  const approvalTtlMs = Number.isInteger(options.approvalTtlMs) && options.approvalTtlMs >= 1000 && options.approvalTtlMs <= 120000 ? options.approvalTtlMs : 30000;
  const confirmActuation = typeof options.confirmActuation === 'function' ? options.confirmActuation : null;
  const maxPending = Number.isInteger(options.maxPending) && options.maxPending >= 1 && options.maxPending <= 100 ? options.maxPending : 20;
  const audit = await new AuditLog(options.auditPath || path.join(process.cwd(), 'data', 'home-bridge.audit.jsonl'), clock).open();
  const pending = new Map(); const usedRequestIds = audit.requestIds; let pendingReservations = 0;

  async function request(apiPath, method, body) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = { accept: 'application/json', authorization: 'Bearer ' + token };
    const init = { method, headers, redirect: 'error', signal: controller.signal };
    if (body !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
    try {
      const response = await fetchImpl(baseUrl + apiPath, init);
      const text = await response.text(); let payload = null;
      if (text) { try { payload = JSON.parse(text); } catch { throw Object.assign(new Error('invalid_home_assistant_response'), { code: 'INVALID_RESPONSE' }); } }
      if (!response.ok) throw Object.assign(new Error('home_assistant_http_' + response.status), { code: 'HOME_ASSISTANT_HTTP_' + response.status });
      return payload;
    } catch (error) {
      if (error && error.code && /^[A-Z0-9_]{1,48}$/.test(error.code)) throw error;
      throw Object.assign(new Error('home_assistant_unavailable'), { code: error && error.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'HOME_ASSISTANT_UNAVAILABLE' });
    } finally { clearTimeout(timer); }
  }

  function getDevice(entityId) {
    const device = allowlist.get(entityId); if (!device) throw new Error('device_not_allowlisted'); return device;
  }

  async function readState(entityId) {
    const device = getDevice(entityId); if (!device.read) throw new Error('device_read_not_allowlisted');
    try {
      const state = await request('/api/states/' + encodeURIComponent(entityId), 'GET');
      if (!state || state.entity_id !== entityId) throw Object.assign(new Error('home_assistant_entity_mismatch'), { code: 'ENTITY_MISMATCH' });
      const attributes = {};
      for (const key of device.readAttributes) if (state && state.attributes && Object.prototype.hasOwnProperty.call(state.attributes, key)) attributes[key] = state.attributes[key];
      await audit.append('state.read', { entityId, outcome: 'success' });
      return Object.freeze({ entityId, state: state && typeof state.state === 'string' ? state.state : null,
        lastChanged: state && state.last_changed || null, attributes: Object.freeze(attributes) });
    } catch (error) { await audit.append('state.read', { entityId, outcome: 'failed', error: errorCode(error) }); throw error; }
  }

  async function requestActuation(input = {}) {
    let entityId = null;
    let service = null;
    let requestId = null;
    let serviceData;
    let approvalId;
    let expiresAt;
    let detail;
    let reservedSlot = false;
    try {
      plainObject(input, 'actuation request');
      entityId = input.entityId;
      service = input.service;
      const device = getDevice(entityId);
      const operation = device.operations.get(service);
      if (!operation) throw new Error('operation_not_allowlisted');
      if (pending.size + pendingReservations >= maxPending) throw new Error('pending_approval_capacity_reached');
      pendingReservations++;
      reservedSlot = true;
      requestId = input.requestId == null ? crypto.randomUUID() : input.requestId;
      if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{8,120}$/.test(requestId)) throw new TypeError('requestId must be 8-120 safe characters');
      if (usedRequestIds.has(requestId)) throw new Error('request_replay_detected');
      if (usedRequestIds.size >= 10000) throw new Error('request_id_capacity_reached');
      serviceData = validateServiceData(input.serviceData === undefined ? {} : input.serviceData, operation);
      approvalId = crypto.randomBytes(32).toString('base64url');
      expiresAt = now() + approvalTtlMs;
      detail = Object.freeze({ entityId, service, serviceData: Object.freeze({ ...serviceData }) });
      // Reserve synchronously before the first await to close concurrent replay races.
      usedRequestIds.add(requestId);
    } catch (error) {
      const safeEntityId = typeof entityId === 'string' && ENTITY_ID.test(entityId) ? entityId : null;
      const safeService = typeof service === 'string' && /^[a-z][a-z0-9_]*$/.test(service) ? service : null;
      if (reservedSlot) { pendingReservations--; reservedSlot = false; }
      await audit.append('actuation.rejected', {
        entityId: safeEntityId,
        service: safeService,
        reason: String(error && error.message || 'request_rejected').slice(0, 120)
      });
      throw error;
    }
    try {
      await audit.append('actuation.requested', { requestId, approvalId, entityId, service, serviceData });
      pending.set(approvalId, { detail, expiresAt, requestId });
      return Object.freeze({
        approvalId,
        expiresAt: new Date(expiresAt).toISOString(),
        summary: detail,
        requiresHumanConfirmation: true
      });
    } finally { if (reservedSlot) pendingReservations--; }
  }

  async function confirmAndExecute(approvalId) {
    if (typeof approvalId !== 'string' || !pending.has(approvalId)) throw new Error('approval_missing_or_already_consumed');
    const item = pending.get(approvalId); pending.delete(approvalId);
    if (item.expiresAt <= now()) {
      await audit.append('actuation.expired', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service });
      throw new Error('approval_expired');
    }
    if (!confirmActuation) {
      await audit.append('actuation.denied', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, reason: 'confirmation_unavailable' });
      throw new Error('human_confirmation_unavailable');
    }
    let approved = false;
    try { approved = (await confirmActuation(item.detail)) === true; }
    catch {
      await audit.append('actuation.denied', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, reason: 'confirmation_error' });
      throw new Error('human_confirmation_failed');
    }
    if (item.expiresAt <= now()) {
      await audit.append('actuation.expired', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, reason: 'expired_during_confirmation' });
      throw new Error('approval_expired');
    }
    if (!approved) {
      await audit.append('actuation.denied', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, reason: 'human_declined' });
      return Object.freeze({ executed: false, reason: 'human_declined' });
    }
    await audit.append('actuation.approved', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service });
    try {
      const result = await request('/api/services/' + item.detail.entityId.split('.')[0] + '/' + item.detail.service, 'POST',
        { entity_id: item.detail.entityId, ...item.detail.serviceData });
      await audit.append('actuation.completed', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, outcome: 'success' });
      return Object.freeze({ executed: true, result });
    } catch (error) {
      await audit.append('actuation.failed', { requestId: item.requestId, approvalId, entityId: item.detail.entityId, service: item.detail.service, error: errorCode(error) });
      throw error;
    }
  }

  return Object.freeze({
    schema: SCHEMA, locality: 'local-only',
    listDevices: () => [...allowlist.values()].map(device => Object.freeze({
      entityId: device.entityId, read: device.read, readAttributes: [...device.readAttributes], operations: [...device.operations.keys()]
    })),
    readState, requestActuation, confirmAndExecute,
    verifyAudit: () => audit.verify(),
    close: async () => { pending.clear(); await audit.close(); }
  });
}

module.exports = { SCHEMA, isLocalAddress, validateBaseUrl, normalizeAllowlist, validateServiceData, createHomeBridge };
