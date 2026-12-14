'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PROTOCOLS = new Set(['matter', 'z-wave']);
const STATES = new Set(['locked', 'unlocked', 'unknown']);
const ACTIONS = new Set(['lock', 'unlock']);

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function safeId(value, label) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) {
    throw new Error(label + '_invalid');
  }
  return value;
}
function normalizeDevice(device) {
  if (!device || typeof device !== 'object') throw new Error('device_invalid');
  const id = safeId(device.id, 'device_id');
  if (!PROTOCOLS.has(device.protocol)) throw new Error('protocol_unsupported');
  if (!['simulation'].includes(device.mode)) throw new Error('physical_adapter_not_supported');
  if (!STATES.has(device.initialState || 'unknown')) throw new Error('state_invalid');
  return Object.freeze({ id, protocol: device.protocol, mode: 'simulation', initialState: device.initialState || 'unknown' });
}

/** A deliberately non-actuating adapter for protocol contract tests and UI development. */
function createSimulationAdapter(device) {
  const normalized = normalizeDevice(device);
  let state = normalized.initialState;
  let online = true;
  return Object.freeze({
    protocol: normalized.protocol,
    mode: 'simulation',
    async read() { return online ? { state, observedAt: new Date().toISOString(), source: 'simulation' } : null; },
    async apply(action) {
      if (!online) throw new Error('adapter_offline');
      if (!ACTIONS.has(action)) throw new Error('action_invalid');
      state = action === 'lock' ? 'locked' : 'unlocked';
      return { state, simulated: true };
    },
    setOnline(value) { online = Boolean(value); },
    getState() { return state; }
  });
}

async function createLocksAccess(options) {
  if (!options || typeof options !== 'object') throw new Error('options_required');
  if (options.mode !== 'simulation') throw new Error('simulation_mode_required');
  if (typeof options.auditPath !== 'string' || !options.auditPath) throw new Error('audit_path_required');
  if (typeof options.confirm !== 'function') throw new Error('human_confirmation_callback_required');
  const devices = new Map();
  for (const item of options.devices || []) {
    const d = normalizeDevice(item);
    if (devices.has(d.id)) throw new Error('duplicate_device');
    const adapter = options.adapters && options.adapters[d.id];
    if (!adapter || adapter.mode !== 'simulation' || adapter.protocol !== d.protocol ||
        typeof adapter.read !== 'function' || typeof adapter.apply !== 'function') throw new Error('simulation_adapter_required');
    devices.set(d.id, { config: d, adapter });
  }
  const principals = new Set((options.authorizedPrincipals || []).map(x => safeId(x, 'principal')));
  const pending = new Map();
  const usedRequests = new Set();
  let sequence = 0;
  let previousHash = 'GENESIS';
  const auditPath = path.resolve(options.auditPath);
  await fs.mkdir(path.dirname(auditPath), { recursive: true });
  let existing = '';
  try { existing = await fs.readFile(auditPath, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (existing && !existing.endsWith('\n')) throw new Error('audit_truncated_fail_closed');
  for (const line of existing.split('\n').filter(Boolean)) {
    let entry;
    try { entry = JSON.parse(line); } catch { throw new Error('audit_invalid_fail_closed'); }
    const { hash, ...body } = entry;
    if (body.previousHash !== previousHash || digest(body) !== hash) throw new Error('audit_chain_invalid_fail_closed');
    previousHash = hash;
    if (body.requestId) usedRequests.add(body.requestId);
    sequence = Math.max(sequence, body.sequence || 0);
  }
  let closed = false;
  let auditQueue = Promise.resolve();
  function audit(type, fields = {}) {
    const write = async () => {
      const body = { sequence: ++sequence, at: new Date().toISOString(), type, previousHash, ...fields };
      const hash = digest(body);
      await fs.appendFile(auditPath, JSON.stringify({ ...body, hash }) + '\n', { encoding: 'utf8', mode: 0o600 });
      previousHash = hash;
      return hash;
    };
    const result = auditQueue.then(write);
    auditQueue = result.catch(() => {});
    return result;
  }
  function ensureOpen() { if (closed) throw new Error('system_closed'); }
  async function readState(deviceId) {
    ensureOpen();
    const record = devices.get(safeId(deviceId, 'device_id'));
    if (!record) throw new Error('device_not_allowlisted');
    const state = await record.adapter.read();
    if (!state || !STATES.has(state.state)) {
      await audit('read_unavailable', { deviceId, protocol: record.config.protocol });
      return { state: 'unknown', safe: true, actuationAllowed: false };
    }
    return { state: state.state, observedAt: state.observedAt, source: state.source, actuationAllowed: state.state !== 'unknown' };
  }
  async function request({ deviceId, action, principal, requestId }) {
    ensureOpen();
    safeId(deviceId, 'device_id'); safeId(principal, 'principal'); safeId(requestId, 'request_id');
    if (!ACTIONS.has(action)) throw new Error('action_invalid');
    if (!principals.has(principal)) { await audit('request_denied', { deviceId, principal, action, reason: 'principal_not_authorized', requestId }); throw new Error('principal_not_authorized'); }
    const record = devices.get(deviceId);
    if (!record) { await audit('request_denied', { deviceId, principal, action, reason: 'device_not_allowlisted', requestId }); throw new Error('device_not_allowlisted'); }
    if (usedRequests.has(requestId)) { await audit('request_denied', { deviceId, principal, action, reason: 'request_replay', requestId }); throw new Error('request_replay'); }
    usedRequests.add(requestId); // reserve synchronously before the first await to prevent concurrent replay\n    const observed = await record.adapter.read();
    if (!observed || !STATES.has(observed.state) || observed.state === 'unknown') {
      await audit('request_denied', { deviceId, principal, action, reason: 'state_unknown_or_offline', requestId });
      throw new Error('state_unknown_or_offline');
    }
    // No automatic unlock, and no operation may bypass a human decision.
    const approvalId = crypto.randomUUID();
    pending.set(approvalId, { deviceId, action, principal, requestId, createdAt: Date.now() });
    await audit('approval_requested', { deviceId, protocol: record.config.protocol, action, principal, requestId, approvalId });
    return { approvalId, requiresHumanConfirmation: true, simulatedOnly: true, deviceId, action };
  }
  async function confirm(approvalId) {
    ensureOpen(); safeId(approvalId, 'approval_id');
    const item = pending.get(approvalId);
    if (!item) throw new Error('approval_missing_or_consumed');
    pending.delete(approvalId); // one-shot, consumed before awaiting external confirmation
    const record = devices.get(item.deviceId);
    let approved = false;
    try {
      approved = await options.confirm(Object.freeze({ ...item, protocol: record.config.protocol, simulatedOnly: true })) === true;
    } catch { approved = false; }
    if (!approved) {
      await audit('approval_declined', { deviceId: item.deviceId, principal: item.principal, action: item.action, requestId: item.requestId });
      return { executed: false, reason: 'human_declined' };
    }
    const current = await record.adapter.read();
    if (!current || current.state === 'unknown') {
      await audit('execution_blocked', { deviceId: item.deviceId, principal: item.principal, action: item.action, requestId: item.requestId, reason: 'state_unknown_or_offline' });
      return { executed: false, reason: 'state_unknown_or_offline' };
    }
    try {
      const result = await record.adapter.apply(item.action);
      await audit('simulated_action', { deviceId: item.deviceId, protocol: record.config.protocol, principal: item.principal, action: item.action, requestId: item.requestId, resultingState: result.state });
      return { executed: true, simulated: true, state: result.state };
    } catch {
      await audit('execution_failed', { deviceId: item.deviceId, principal: item.principal, action: item.action, requestId: item.requestId, reason: 'adapter_failure' });
      return { executed: false, reason: 'adapter_failure' };
    }
  }
  async function verifyAudit() {
    const content = await fs.readFile(auditPath, 'utf8').catch(e => e.code === 'ENOENT' ? '' : Promise.reject(e));
    if (content && !content.endsWith('\n')) return { valid: false, reason: 'truncated' };
    let previous = 'GENESIS'; let count = 0;
    try {
      for (const line of content.split('\n').filter(Boolean)) {
        const entry = JSON.parse(line); const { hash, ...body } = entry;
        if (body.previousHash !== previous || digest(body) !== hash) return { valid: false, reason: 'hash_mismatch', count };
        previous = hash; count++;
      }
      return { valid: true, count, head: previous };
    } catch { return { valid: false, reason: 'invalid_record', count }; }
  }
  return Object.freeze({
    listDevices: () => [...devices.values()].map(x => ({ ...x.config })),
    readState, request, confirm, verifyAudit,
    close() { closed = true; pending.clear(); }
  });
}
module.exports = { createLocksAccess, createSimulationAdapter, normalizeDevice };
