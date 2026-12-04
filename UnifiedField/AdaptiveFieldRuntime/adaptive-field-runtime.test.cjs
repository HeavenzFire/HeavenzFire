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
