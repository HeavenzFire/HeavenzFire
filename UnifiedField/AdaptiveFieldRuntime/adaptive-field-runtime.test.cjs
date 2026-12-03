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
    const duplicate = runtime.submitIntent({ goal: 'Compute again', requires: ['compute'], idempotencyKey: 'same-work' });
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

test('recovers an interrupted running intent as queued', () => {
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
    return runtime.drain().then(() => {
      assert.equal(runtime.getIntent(intent.id).status, 'completed');
      runtime.close();
    });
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
