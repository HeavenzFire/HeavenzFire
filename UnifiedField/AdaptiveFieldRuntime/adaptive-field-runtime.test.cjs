'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AdaptiveFieldRuntime } = require('./adaptive-field-runtime.cjs');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afr-'));
  return { dir, ledgerPath: path.join(dir, 'events.jsonl'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('routes by live capability fit, not a fixed role sequence', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    const calls = [];
    runtime.registerAgent({ id: 'writer', capabilities: ['write'], handler: async () => { calls.push('writer'); return 'written'; } });
    runtime.registerAgent({ id: 'analyzer', capabilities: ['analyze'], handler: async () => { calls.push('analyzer'); return 'analyzed'; } });
    const a = runtime.submitIntent({ goal: 'Inspect evidence', requires: ['analyze'] });
    const b = runtime.submitIntent({ goal: 'Draft report', requires: ['write'] });
    await runtime.drain();
    assert.equal(runtime.getIntent(a.id).status, 'completed');
    assert.equal(runtime.getIntent(b.id).status, 'completed');
    assert.deepEqual(new Set(calls), new Set(['writer', 'analyzer']));
    runtime.close();
  } finally { f.cleanup(); }
});

test('persists completion and deduplicates repeated idempotency keys', async () => {
  const f = fixture();
  try {
    let count = 0;
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => ++count });
    const first = runtime.submitIntent({ goal: 'Compute', requires: ['compute'], idempotencyKey: 'same-work' });
    const duplicate = runtime.submitIntent({ goal: 'Compute', requires: ['compute'], idempotencyKey: 'same-work' });
    assert.equal(first.id, duplicate.id);
    await runtime.drain();
    runtime.close();
    const recovered = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.equal(recovered.getIntent(first.id).status, 'completed');
    assert.equal(recovered.getIntent(first.id).result, 1);
    assert.equal(count, 1);
    recovered.close();
  } finally { f.cleanup(); }
});

test('rejects idempotency-key reuse when the intent payload differs', () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.submitIntent({ goal: 'Transfer report', requires: ['write'], payload: { reportId: 'A' }, idempotencyKey: 'same-key' });
    assert.throws(
      () => runtime.submitIntent({ goal: 'Transfer report', requires: ['write'], payload: { reportId: 'B' }, idempotencyKey: 'same-key' }),
      /idempotencyKey reused with different intent content/
    );
    runtime.close();
  } finally { f.cleanup(); }
});

test('a throwing creation listener cannot strand a durable queued intent', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.on('intent_created', () => { throw new Error('observer failure'); });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => 'done' });
    const item = runtime.submitIntent({ goal: 'Run despite observer failure', requires: ['compute'] });
    await runtime.drain();
    assert.equal(runtime.getIntent(item.id).status, 'completed');
    assert.equal(runtime.listenerFailures[0].event, 'intent_created');
    assert.equal(runtime.listenerFailures[0].errorName, 'ListenerFailure');
    runtime.close();
  } finally { f.cleanup(); }
});

test('a throwing completion listener cannot turn completion into failure', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => 'durable-result' });
    runtime.on('intent_completed', () => { throw new Error('listener must not rewrite task state'); });
    const item = runtime.submitIntent({ goal: 'Complete once', requires: ['compute'] });
    await runtime.drain();
    assert.equal(runtime.getIntent(item.id).status, 'completed');
    assert.equal(runtime.getIntent(item.id).result, 'durable-result');
    const events = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(events.filter(event => event.type === 'intent_completed').length, 1);
    assert.equal(events.filter(event => event.type === 'intent_failed').length, 0);
    assert.equal(runtime.listenerFailures[0].event, 'intent_completed');
    runtime.close();
  } finally { f.cleanup(); }
});

test('an asynchronous listener rejection is observed without becoming a task failure', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => 'done' });
    runtime.on('intent_completed', async () => { throw new Error('async observer failure'); });
    const item = runtime.submitIntent({ goal: 'Keep observer failures separate', requires: ['compute'] });
    await runtime.drain();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(runtime.getIntent(item.id).status, 'completed');
    assert.equal(runtime.listenerFailures[0].event, 'intent_completed');
    runtime.close();
  } finally { f.cleanup(); }
});

test('retries a failed registered handler within the configured bound', async () => {
  const f = fixture();
  try {
    let calls = 0;
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 2 });
    runtime.registerAgent({ id: 'flaky', capabilities: ['fetch'], handler: async () => {
      calls++;
      if (calls === 1) throw new Error('temporary failure');
      return { ok: true };
    } });
    const item = runtime.submitIntent({ goal: 'Fetch local fixture', requires: ['fetch'] });
    await runtime.drain();
    assert.equal(calls, 2);
    assert.equal(runtime.getIntent(item.id).status, 'completed');
    assert.equal(runtime.getIntent(item.id).attempts, 2);
    runtime.close();
  } finally { f.cleanup(); }
});

test('recovers an interrupted running intent as queued', async () => {
  const f = fixture();
  try {
    const intent = {
      id: 'recover-me', goal: 'Resume safely', requires: ['resume'], payload: {},
      priority: 0, idempotencyKey: 'recover-me', status: 'running', attempts: 1,
      createdAt: 1, updatedAt: 2, assignedAgent: 'old-worker', result: null, error: null
    };
    const events = [
      { type: 'intent_created', intent },
      { type: 'intent_started', id: intent.id, agentId: 'old-worker', attempts: 1, at: 2 }
    ];
    fs.writeFileSync(f.ledgerPath, events.map(x => JSON.stringify(x)).join('\n') + '\n');
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.equal(runtime.getIntent(intent.id).status, 'queued');
    runtime.registerAgent({ id: 'new-worker', capabilities: ['resume'], handler: async () => 'resumed' });
    await runtime.drain();
    assert.equal(runtime.getIntent(intent.id).status, 'completed');
    runtime.close();
  } finally { f.cleanup(); }
});

test('rejects unknown capabilities and unsafe handler registration shapes', () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.throws(() => runtime.submitIntent({ goal: 'No capability', requires: [] }), /requires/);
    assert.throws(() => runtime.registerAgent({ id: 'bad', capabilities: ['x'], handler: 'node -e' }), /handler/);
    runtime.close();
  } finally { f.cleanup(); }
});

test('secure mode fails closed when no authorization provider is configured', () => {
  const f = fixture();
  try {
    assert.throws(
      () => new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, authorizationRequired: true }),
      /authorize callback is required/
    );
  } finally { f.cleanup(); }
});

test('denied intent authorization is durably audited and never queued or executed', async () => {
  const f = fixture();
  try {
    let handlerCalls = 0;
    const runtime = new AdaptiveFieldRuntime({
      ledgerPath: f.ledgerPath,
      authorizationRequired: true,
      authorize: ({ action }) => ({
        allowed: action === 'agent.register',
        principalId: 'host.operator',
        policyId: 'local-policy-v1',
        decisionId: 'decision-' + action,
        authorizationRef: 'approval-record-' + action
      })
    });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => { handlerCalls++; return 'done'; } });
    assert.throws(
      () => runtime.submitIntent({ id: 'denied-1', goal: 'Denied operation', requires: ['compute'] }),
      /authorization denied/
    );
    await runtime.drain();
    assert.equal(handlerCalls, 0);
    assert.equal(runtime.getIntent('denied-1'), null);
    const events = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    const denied = events.find(event => event.type === 'authorization_decision' && event.action === 'intent.submit');
    assert.equal(denied.allowed, false);
    assert.equal(events.some(event => event.type === 'intent_created' && event.intent.id === 'denied-1'), false);
    assert.ok(events.some(event => event.type === 'authorization_decision' && event.action === 'intent.submit'));
    assert.equal(events.some(event => event.type === 'intent_created'), false);
    runtime.close();
  } finally { f.cleanup(); }
});

test('approved intent carries durable authorization provenance before creation', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({
      ledgerPath: f.ledgerPath,
      authorizationRequired: true,
      authorize: ({ action, subjectId }) => ({
        allowed: true,
        principalId: 'service.local',
        policyId: 'policy-2026-12',
        decisionId: 'decision-' + action + '-' + subjectId,
        authorizationRef: 'review-ticket-481'
      })
    });
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async () => ({ ok: true }) });
    const item = runtime.submitIntent({ id: 'approved-1', goal: 'Authorized operation', requires: ['compute'] });
    await runtime.drain();
    assert.equal(item.authorization.principalId, 'service.local');
    assert.equal(item.authorization.policyId, 'policy-2026-12');
    assert.equal(item.authorization.authorizationRef, 'review-ticket-481');
    const events = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    const decisionIndex = events.findIndex(event => event.type === 'authorization_decision' && event.action === 'intent.submit');
    const creationIndex = events.findIndex(event => event.type === 'intent_created' && event.intent.id === 'approved-1');
    assert.ok(decisionIndex >= 0 && decisionIndex < creationIndex);
    assert.equal(events[creationIndex].intent.authorization.decisionId, 'decision-intent.submit-approved-1');
    runtime.close();
  } finally { f.cleanup(); }
});

test('denied agent registration is audited and does not create an executable handler', () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({
      ledgerPath: f.ledgerPath,
      authorizationRequired: true,
      authorize: () => ({
        allowed: false,
        principalId: 'untrusted.plugin',
        policyId: 'deny-all',
        decisionId: 'denied-agent-registration',
        authorizationRef: 'policy-denial'
      })
    });
    assert.throws(
      () => runtime.registerAgent({ id: 'untrusted', capabilities: ['admin'], handler: async () => 'should-not-run' }),
      /authorization denied/
    );
    assert.equal(runtime.agents, undefined);
    assert.equal(runtime.intents, undefined);
    assert.equal(runtime.active, undefined);
    const events = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'authorization_decision');
    assert.equal(events[0].action, 'agent.register');
    assert.equal(events[0].allowed, false);
    runtime.close();
  } finally { f.cleanup(); }
});

test('payload is detached from caller mutation and rejects executable or accessor values', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    let observed;
    runtime.registerAgent({ id: 'worker', capabilities: ['compute'], handler: async ({ intent }) => { observed = intent.payload; return 'done'; } });
    const payload = { nested: { value: 1 } };
    runtime.submitIntent({ goal: 'Snapshot payload', requires: ['compute'], payload });
    payload.nested.value = 99;
    await runtime.drain();
    assert.equal(observed.nested.value, 1);
    assert.throws(() => runtime.submitIntent({ goal: 'Reject function', requires: ['compute'], payload: { run: () => {} } }), /JSON data only/);
    const accessorPayload = {};
    Object.defineProperty(accessorPayload, 'secret', { enumerable: true, get() { throw new Error('getter executed'); } });
    assert.throws(() => runtime.submitIntent({ goal: 'Reject accessor', requires: ['compute'], payload: accessorPayload }), /accessors/);
    const accessorArray = [1];
    Object.defineProperty(accessorArray, '0', { enumerable: true, get() { throw new Error('array getter executed'); } });
    assert.throws(() => runtime.submitIntent({ goal: 'Reject array accessor', requires: ['compute'], payload: accessorArray }), /holes or accessors/);
    runtime.close();
  } finally { f.cleanup(); }
});


test('secure mode rejects malformed and asynchronous policy decisions without executing work', () => {
  const f = fixture();
  try {
    for (const authorize of [
      () => ({ allowed: true, principalId: 'ok' }),
      () => Promise.resolve({
        allowed: true,
        principalId: 'host.operator',
        policyId: 'policy-v1',
        decisionId: 'async-decision',
        authorizationRef: 'approval-async'
      })
    ]) {
      const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, authorizationRequired: true, authorize });
      assert.throws(
        () => runtime.submitIntent({ id: 'invalid-policy', goal: 'Must not run', requires: ['compute'] }),
        /authorization denied/
      );
      assert.equal(runtime.getIntent('invalid-policy'), null);
      runtime.close();
    }
    assert.equal(fs.existsSync(f.ledgerPath), false);
  } finally { f.cleanup(); }
});


test('secure mode cannot be bypassed by shadowing public properties or injecting public registries', () => {
  const f = fixture();
  try {
    let handlerCalls = 0;
    const runtime = new AdaptiveFieldRuntime({
      ledgerPath: f.ledgerPath,
      authorizationRequired: true,
      authorize: () => ({
        allowed: false,
        principalId: 'untrusted',
        policyId: 'deny-all',
        decisionId: 'immutable-policy-denial',
        authorizationRef: 'deny-record'
      })
    });
    runtime.authorizationRequired = false;
    runtime.authorize = () => ({
      allowed: true,
      principalId: 'spoofed',
      policyId: 'spoofed',
      decisionId: 'spoofed',
      authorizationRef: 'spoofed'
    });
    runtime.agents = new Map([['spoofed', {
      id: 'spoofed',
      capabilities: new Set(['admin']),
      handler: async () => { handlerCalls++; },
      maxConcurrent: 1,
      weight: 1
    }]]);
    runtime.intents = new Map();
    runtime.active = new Map();

    assert.throws(
      () => runtime.registerAgent({ id: 'blocked', capabilities: ['admin'], handler: async () => { handlerCalls++; } }),
      /authorization denied/
    );
    assert.throws(
      () => runtime.submitIntent({ id: 'blocked-intent', goal: 'Must stay blocked', requires: ['admin'] }),
      /authorization denied/
    );
    assert.equal(handlerCalls, 0);
    const events = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(events.length, 2);
    assert.equal(events.every(event => event.type === 'authorization_decision' && event.allowed === false), true);
    runtime.close();
  } finally { f.cleanup(); }
});

test('accepts metadata exactly at the UTF-8 byte limit and rejects one byte over before appending', () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxObservationBytes: 256 });
    const atLimit = { note: 'é'.repeat(122) + 'x' };
    const overLimit = { note: 'é'.repeat(122) + 'xx' };
    assert.equal(Buffer.byteLength(JSON.stringify(atLimit), 'utf8'), 256);
    assert.equal(Buffer.byteLength(JSON.stringify(overLimit), 'utf8'), 257);
    const accepted = runtime.observe('test.accepted', atLimit);
    assert.deepEqual(accepted.data, atLimit);
    assert.throws(() => runtime.observe('test.oversized', overLimit), /observation data exceeds maxObservationBytes/);
    const persisted = fs.readFileSync(f.ledgerPath, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(persisted.length, 1, 'the over-limit observation must not be appended');
    assert.deepEqual(persisted[0].data, atLimit);
    runtime.close();
  } finally { f.cleanup(); }
});

test('validates the configured observation byte limit', () => {
  const f = fixture();
  try {
    for (const maxObservationBytes of [0, 255, 65537, 1.5, NaN]) {
      assert.throws(
        () => new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxObservationBytes }),
        /maxObservationBytes must be an integer from 256 to 65536/
      );
    }
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxObservationBytes: 65536 });
    runtime.close();
  } finally { f.cleanup(); }
});
test('rejects non-object and non-serializable observation metadata before persistence', () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.throws(() => runtime.observe('test.invalid', 'raw string'), /observation data must be a JSON object/);
    assert.throws(() => runtime.observe('test.invalid', null), /observation data must be a JSON object/);
    const cyclic = {};
    cyclic.self = cyclic;
    assert.throws(() => runtime.observe('test.cyclic', cyclic), /observation data must be JSON-serializable/);
    assert.throws(() => runtime.observe('test.date', new Date()), /observation data must serialize to a JSON object/);
    assert.throws(() => runtime.observe('test.tojson-string', { toJSON: () => 'not-an-object' }), /observation data must serialize to a JSON object/);
    assert.throws(() => runtime.observe('test.tojson-array', { toJSON: () => ['not', 'an', 'object'] }), /observation data must serialize to a JSON object/);
    assert.throws(() => runtime.observe('test.tojson-null', { toJSON: () => null }), /observation data must serialize to a JSON object/);
    assert.equal(fs.existsSync(f.ledgerPath), false, 'invalid metadata must not be persisted');
    runtime.close();
  } finally { f.cleanup(); }
});
