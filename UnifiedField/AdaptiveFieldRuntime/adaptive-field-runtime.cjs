'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { EventEmitter } = require('node:events');

function cloneJsonData(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!value || typeof value !== 'object') throw new TypeError('payload must contain JSON data only');
  if (seen.has(value)) throw new TypeError('payload must not contain cycles');
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('payload objects must be plain JSON objects');
  }
  seen.add(value);
  let copy;
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) throw new TypeError('payload arrays must be plain arrays');
    copy = [];
    for (let i = 0; i < value.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
        throw new TypeError('payload arrays must not contain holes or accessors');
      }
      copy.push(cloneJsonData(descriptor.value, seen));
    }
    const extraKeys = Reflect.ownKeys(value).filter(key => key !== 'length' &&
      !(typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < value.length));
    if (extraKeys.length) throw new TypeError('payload arrays must not contain extra properties');
  } else {
    copy = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new TypeError('payload contains a forbidden object key');
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
        throw new TypeError('payload must not contain accessors or non-enumerable properties');
      }
      copy[key] = cloneJsonData(descriptor.value, seen);
    }
  }
  seen.delete(value);
  return copy;
}

/**
 * Adaptive Field Runtime v0.1
 *
 * Event-driven capability mesh. Work is matched dynamically to available
 * registered handlers; there is no fixed agent order or generated-code path.
 * One process is the authoritative ledger writer in this increment.
 */
class AdaptiveFieldRuntime extends EventEmitter {
  #authorizationRequired;
  #authorizePolicy;
  #agents = new Map();
  #intents = new Map();
  #active = new Map();
  constructor({ ledgerPath, maxAttempts = 2, maxObservationBytes = 16 * 1024, now = () => Date.now(), authorizationRequired = false, authorize = null } = {}) {
    super();
    if (!ledgerPath) throw new TypeError('ledgerPath is required');
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      throw new RangeError('maxAttempts must be an integer from 1 to 10');
    }
    if (!Number.isInteger(maxObservationBytes) || maxObservationBytes < 256 || maxObservationBytes > 65536) {
      throw new RangeError('maxObservationBytes must be an integer from 256 to 65536');
    }
    this.ledgerPath = path.resolve(ledgerPath);
    this.maxAttempts = maxAttempts;
    this.maxObservationBytes = maxObservationBytes;
    if (typeof authorizationRequired !== 'boolean') throw new TypeError('authorizationRequired must be boolean');
    if (authorizationRequired && typeof authorize !== 'function') throw new TypeError('authorize callback is required when authorizationRequired is true');
    this.#authorizationRequired = authorizationRequired;
    this.#authorizePolicy = authorize;
    this.now = now;
    this.#agents = new Map();
    this.#intents = new Map();
    this.#active = new Map();
    this.listenerFailures = [];
    this.closed = false;
    fs.mkdirSync(path.dirname(this.ledgerPath), { recursive: true });
    this.#replay();
  }

  registerAgent({ id, capabilities, handler, maxConcurrent = 1, weight = 1 }) {
    this.#assertOpen();
    if (typeof id !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(id)) {
      throw new TypeError('agent id must be a stable identifier');
    }
    if (!Array.isArray(capabilities) || capabilities.length === 0 ||
        capabilities.some(c => typeof c !== 'string' || !/^[a-zA-Z0-9._:-]{1,100}$/.test(c))) {
      throw new TypeError('capabilities must be a non-empty list of capability identifiers');
    }
    if (typeof handler !== 'function') throw new TypeError('handler must be a locally registered function');
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 32) {
      throw new RangeError('maxConcurrent must be 1..32');
    }
    if (!Number.isFinite(weight) || weight <= 0 || weight > 100) throw new RangeError('weight must be >0 and <=100');
    const normalizedCapabilities = [...new Set(capabilities)];
    this.#authorize('agent.register', id, { id, capabilities: normalizedCapabilities, maxConcurrent, weight });
    this.#agents.set(id, { id, capabilities: new Set(normalizedCapabilities), handler, maxConcurrent, weight });
    this.#notify('agent_registered', { id, capabilities: [...new Set(capabilities)] });
    this.#schedule();
    return { id, capabilities: [...new Set(capabilities)] };
  }

  submitIntent({ id = crypto.randomUUID(), goal, requires, payload = {}, priority = 0, idempotencyKey } = {}) {
    this.#assertOpen();
    if (typeof id !== 'string' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(id)) throw new TypeError('intent id must be a stable identifier');
    if (typeof goal !== 'string' || !goal.trim() || goal.length > 2000) throw new TypeError('goal must be 1..2000 characters');
    if (!Array.isArray(requires) || requires.length === 0 ||
        requires.some(c => typeof c !== 'string' || !/^[a-zA-Z0-9._:-]{1,100}$/.test(c))) {
      throw new TypeError('requires must be a non-empty capability list');
    }
    if (!Number.isFinite(priority) || priority < -100 || priority > 100) throw new RangeError('priority must be -100..100');
    const key = idempotencyKey ?? id;
    if (typeof key !== 'string' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(key)) throw new TypeError('invalid idempotencyKey');
    const normalized = { goal: goal.trim(), requires: [...new Set(requires)], payload: cloneJsonData(payload), priority };
    const authorization = this.#authorize('intent.submit', id, normalized);
    const prior = [...this.#intents.values()].find(x => x.idempotencyKey === key);
    if (prior) {
      const priorInput = { goal: prior.goal, requires: prior.requires, payload: prior.payload, priority: prior.priority };
      if (!isDeepStrictEqual(priorInput, normalized)) {
        throw new Error('idempotencyKey reused with different intent content');
      }
      return this.getIntent(prior.id);
    }
    if (this.#intents.has(id)) throw new Error('intent id already exists');
    const record = {
      id, ...normalized, idempotencyKey: key, authorization, status: 'queued', attempts: 0,
      createdAt: this.now(), updatedAt: this.now(), assignedAgent: null,
      result: null, error: null
    };
    this.#append({ type: 'intent_created', intent: record });
    this.#intents.set(id, record);
    this.#notify('intent_created', this.getIntent(id));
    this.#schedule();
    return this.getIntent(id);
  }

  getIntent(id) {
    const item = this.#intents.get(id);
    return item ? structuredClone(item) : null;
  }

  listIntents() {
    return [...this.#intents.values()].map(x => structuredClone(x));
  }

  observe(type, data = {}) {
    this.#assertOpen();
    if (typeof type !== 'string' || !/^[a-zA-Z0-9._:-]{1,100}$/.test(type)) throw new TypeError('invalid observation type');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('observation data must be a JSON object');
    let serializedData;
    try { serializedData = JSON.stringify(data); } catch { throw new TypeError('observation data must be JSON-serializable'); }
    if (typeof serializedData !== 'string') throw new TypeError('observation data must be JSON-serializable');
    if (Buffer.byteLength(serializedData, 'utf8') > this.maxObservationBytes) throw new RangeError('observation data exceeds maxObservationBytes (' + this.maxObservationBytes + ')');
    const normalizedData = JSON.parse(serializedData);
    if (!normalizedData || typeof normalizedData !== 'object' || Array.isArray(normalizedData)) {
      throw new TypeError('observation data must serialize to a JSON object');
    }
    const event = { type: 'observation', observationType: type, data: normalizedData, at: this.now() };
    this.#append(event);
    this.#notify('observation', structuredClone(event));
    this.#notify('field_signal', structuredClone(event));
    return event;
  }

  async drain() {
    while (this.#active.size) {
      const pending = [...this.#active.values()].flatMap(slot => [...slot.promises]);
      if (!pending.length) break;
      await Promise.allSettled(pending);
    }
  }

  close() {
    this.closed = true;
    this.removeAllListeners();
  }

  #recordListenerFailure(eventName, error) {
    // Do not inspect arbitrary thrown values: getters and proxies can execute code.
    const errorName = 'ListenerFailure';
    this.listenerFailures.push({ event: String(eventName).slice(0, 100), errorName, at: this.now() });
    if (this.listenerFailures.length > 100) this.listenerFailures.shift();
  }

  #notify(eventName, ...args) {
    // EventEmitter.emit() lets one synchronous listener exception interrupt
    // the caller. That can strand a queued intent or turn a durable completion
    // into a contradictory failure event. Isolate each observer instead.
    for (const listener of this.rawListeners(eventName)) {
      try {
        const returned = listener.apply(this, args);
        if (returned && (typeof returned === 'object' || typeof returned === 'function')) {
          Promise.resolve(returned).catch(error => this.#recordListenerFailure(eventName, error));
        }
      } catch (error) {
        this.#recordListenerFailure(eventName, error);
      }
    }
  }

  #authorize(action, subjectId, request) {
    if (!this.#authorizationRequired) return null;
    let decision;
    try {
      decision = this.#authorizePolicy({ action, subjectId, request: structuredClone(request) });
    } catch {
      throw new Error('authorization denied: policy evaluation failed');
    }
    if (decision && typeof decision.then === 'function') {
      throw new Error('authorization denied: policy callback must be synchronous');
    }
    const valid = decision && typeof decision === 'object' &&
      typeof decision.allowed === 'boolean' &&
      typeof decision.principalId === 'string' && /^[a-zA-Z0-9._:@-]{1,120}$/.test(decision.principalId) &&
      typeof decision.policyId === 'string' && /^[a-zA-Z0-9._:@-]{1,120}$/.test(decision.policyId) &&
      typeof decision.decisionId === 'string' && /^[a-zA-Z0-9._:@-]{1,160}$/.test(decision.decisionId) &&
      typeof decision.authorizationRef === 'string' && decision.authorizationRef.length >= 1 && decision.authorizationRef.length <= 200;
    if (!valid) throw new Error('authorization denied: policy returned an invalid decision record');
    const audit = {
      type: 'authorization_decision',
      action,
      subjectId,
      allowed: decision.allowed,
      principalId: decision.principalId,
      policyId: decision.policyId,
      decisionId: decision.decisionId,
      authorizationRef: decision.authorizationRef,
      at: this.now()
    };
    // Persist the policy decision before any agent registration or intent creation.
    this.#append(audit);
    if (!decision.allowed) throw new Error('authorization denied');
    return {
      principalId: decision.principalId,
      policyId: decision.policyId,
      decisionId: decision.decisionId,
      authorizationRef: decision.authorizationRef
    };
  }

  #assertOpen() {
    if (this.closed) throw new Error('runtime is closed');
  }

  #append(event) {
    const line = Buffer.from(JSON.stringify({ ...event, at: event.at ?? this.now() }) + '\n', 'utf8');
    const fd = fs.openSync(this.ledgerPath, 'a', 0o600);
    try { fs.writeSync(fd, line); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }

  #replay() {
    if (!fs.existsSync(this.ledgerPath)) return;
    let rawBytes = fs.readFileSync(this.ledgerPath);
    // Work on bytes so a torn multi-byte UTF-8 code point cannot shift the
    // truncation offset when the file is decoded with replacement characters.
    if (rawBytes.length && rawBytes[rawBytes.length - 1] !== 0x0a) {
      const lastNewline = rawBytes.lastIndexOf(0x0a);
      const validLength = lastNewline >= 0 ? lastNewline + 1 : 0;
      fs.truncateSync(this.ledgerPath, validLength);
      rawBytes = rawBytes.subarray(0, validLength);
    }
    const raw = rawBytes.toString('utf8');
    const lines = raw.split('\n');
    // A torn final line is ignored; all complete earlier records remain authoritative.
    for (let i = 0; i < lines.length - 1; i++) {
      if (!lines[i]) continue;
      const e = JSON.parse(lines[i]);
      if (e.type === 'intent_created') this.#intents.set(e.intent.id, e.intent);
      if (e.type === 'intent_started' && this.#intents.has(e.id)) {
        const x = this.#intents.get(e.id); x.status = 'running'; x.attempts = e.attempts; x.assignedAgent = e.agentId;
      }
      if (e.type === 'intent_completed' && this.#intents.has(e.id)) {
        const x = this.#intents.get(e.id); x.status = 'completed'; x.result = e.result; x.error = null; x.assignedAgent = e.agentId; x.updatedAt = e.at;
      }
      if (e.type === 'intent_failed' && this.#intents.has(e.id)) {
        const x = this.#intents.get(e.id); x.status = e.terminal ? 'failed' : 'queued'; x.error = e.error; x.assignedAgent = null; x.updatedAt = e.at;
      }
    }
    // A process restart invalidates in-flight execution; retry within the configured bound.
    for (const x of this.#intents.values()) {
      if (x.status === 'running') {
        x.assignedAgent = null;
        if (x.attempts >= this.maxAttempts) {
          x.status = 'failed';
          x.error = 'interrupted after maximum attempts during process restart';
          x.updatedAt = this.now();
          this.#append({ type: 'intent_failed', id: x.id, agentId: null, error: x.error, terminal: true, at: x.updatedAt });
        } else {
          x.status = 'queued';
        }
      }
    }
  }

  #schedule() {
    if (this.closed) return;
    while (true) {
      const queued = [...this.#intents.values()]
        .filter(x => x.status === 'queued' && x.attempts < this.maxAttempts)
        .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
      if (!queued.length) break;
      let choice = null;
      for (const intent of queued) {
        const candidates = [...this.#agents.values()].filter(agent =>
          intent.requires.every(cap => agent.capabilities.has(cap)) &&
          (this.#active.get(agent.id)?.count || 0) < agent.maxConcurrent
        );
        if (!candidates.length) continue;
        // Dynamic fit: capability coverage is exact; load and declared weight influence placement.
        candidates.sort((a, b) => {
          const loadA = (this.#active.get(a.id)?.count || 0) / a.maxConcurrent;
          const loadB = (this.#active.get(b.id)?.count || 0) / b.maxConcurrent;
          return (loadA / a.weight) - (loadB / b.weight) || a.id.localeCompare(b.id);
        });
        choice = { intent, agent: candidates[0] };
        break;
      }
      if (!choice) break;
      this.#dispatch(choice.intent, choice.agent);
    }
  }

  #dispatch(intent, agent) {
    intent.status = 'running';
    intent.attempts += 1;
    intent.assignedAgent = agent.id;
    intent.updatedAt = this.now();
    this.#append({ type: 'intent_started', id: intent.id, agentId: agent.id, attempts: intent.attempts, at: intent.updatedAt });
    const slot = this.#active.get(agent.id) || { count: 0, promises: new Set() };
    slot.count += 1;
    this.#active.set(agent.id, slot);
    const task = Promise.resolve().then(() => agent.handler({
      intent: structuredClone({ id: intent.id, goal: intent.goal, requires: intent.requires, payload: intent.payload }),
      idempotencyKey: intent.idempotencyKey,
      observe: (type, data) => this.observe(type, { intentId: intent.id, ...data })
    })).then(result => {
      const safeResult = result === undefined ? null : result;
      this.#append({ type: 'intent_completed', id: intent.id, agentId: agent.id, result: safeResult, at: this.now() });
      intent.status = 'completed'; intent.result = safeResult; intent.error = null; intent.updatedAt = this.now();
      this.#notify('intent_completed', this.getIntent(intent.id));
    }).catch(error => {
      const message = String(error?.message || error || 'handler failed').slice(0, 500);
      const terminal = intent.attempts >= this.maxAttempts;
      this.#append({ type: 'intent_failed', id: intent.id, agentId: agent.id, error: message, terminal, at: this.now() });
      intent.status = terminal ? 'failed' : 'queued'; intent.error = message; intent.assignedAgent = null; intent.updatedAt = this.now();
      this.#notify('intent_failed', this.getIntent(intent.id));
    }).finally(() => {
      slot.count -= 1;
      slot.promises.delete(task);
      if (slot.count === 0) this.#active.delete(agent.id);
      this.#schedule();
    });
    slot.promises.add(task);
  }
}

module.exports = { AdaptiveFieldRuntime };
