'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AdaptiveFieldRuntime } = require('./adaptive-field-runtime.cjs');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afr-recovery-'));
  return {
    dir,
    ledgerPath: path.join(dir, 'events.jsonl'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

function intentRecord(i, status = 'queued') {
  return {
    id: 'synthetic-' + String(i).padStart(3, '0'),
    goal: 'Synthetic recovery workload ' + i,
    requires: ['recover'],
    payload: { sequence: i },
    priority: i % 5,
    idempotencyKey: 'synthetic-key-' + i,
    status,
    attempts: status === 'running' ? 1 : 0,
    createdAt: i + 1,
    updatedAt: i + 1,
    assignedAgent: status === 'running' ? 'worker-before-crash' : null,
    result: null,
    error: null
  };
}

test('recovers 50 synthetic intents after a torn tail and retries interrupted work idempotently', async () => {
  const f = fixture();
  try {
    const events = [];
    const previouslyApplied = new Set();
    for (let i = 0; i < 50; i++) {
      const status = i < 20 ? 'running' : 'queued';
      const intent = intentRecord(i, status);
      events.push({ type: 'intent_created', intent });
      if (status === 'running') {
        events.push({
          type: 'intent_started',
          id: intent.id,
          agentId: 'worker-before-crash',
          attempts: 1,
          at: i + 2
        });
        // Simulate an external idempotency store that committed before the
        // process crashed, but before AFR could persist intent_completed.
        previouslyApplied.add(intent.idempotencyKey);
      }
    }

    const completeLedger = events.map(event => JSON.stringify(event)).join('\n') + '\n';
    fs.writeFileSync(f.ledgerPath, completeLedger + '{"type":"intent_started","id":"torn-fragment"');

    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 3 });
    assert.equal(runtime.listIntents().length, 50);
    assert.equal(runtime.listIntents().filter(x => x.status === 'queued').length, 50);

    const effectCounts = new Map();
    runtime.registerAgent({
      id: 'recovery-worker',
      capabilities: ['recover'],
      maxConcurrent: 8,
      handler: async ({ intent, idempotencyKey }) => {
        if (!previouslyApplied.has(idempotencyKey)) {
          previouslyApplied.add(idempotencyKey);
          effectCounts.set(intent.id, (effectCounts.get(intent.id) || 0) + 1);
        }
        return { recovered: true, id: intent.id };
      }
    });
    await runtime.drain();

    assert.equal(runtime.listIntents().filter(x => x.status === 'completed').length, 50);
    assert.equal(runtime.listIntents().filter(x => x.attempts > 3).length, 0);
    assert.equal(previouslyApplied.size, 50);
    assert.equal([...effectCounts.values()].every(count => count === 1), true);
    for (const item of runtime.listIntents()) {
      assert.equal(item.result.recovered, true);
      assert.equal(item.attempts, item.id.endsWith('000') || Number(item.id.slice(-3)) < 20 ? 2 : 1);
    }
    runtime.close();

    // A second restart must parse the repaired ledger and retain all completions.
    const recoveredAgain = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 3 });
    assert.equal(recoveredAgain.listIntents().length, 50);
    assert.equal(recoveredAgain.listIntents().filter(x => x.status === 'completed').length, 50);
    recoveredAgain.close();

    const persisted = fs.readFileSync(f.ledgerPath, 'utf8');
    assert.equal(persisted.endsWith('\n'), true);
    assert.equal(persisted.includes('"torn-fragment"'), false);
    for (const line of persisted.trimEnd().split('\n')) assert.doesNotThrow(() => JSON.parse(line));
  } finally {
    f.cleanup();
  }
});

test('fails closed on a malformed complete ledger record without rewriting it', () => {
  const f = fixture();
  try {
    const malformed = '{"type":"intent_created","intent":}\n';
    fs.writeFileSync(f.ledgerPath, malformed);
    assert.throws(() => new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath }), SyntaxError);
    assert.equal(fs.readFileSync(f.ledgerPath, 'utf8'), malformed);
  } finally {
    f.cleanup();
  }
});

test('recovers a ledger containing only a torn first append as an empty ledger', () => {
  const f = fixture();
  try {
    fs.writeFileSync(f.ledgerPath, '{"type":"intent_created"');
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.deepEqual(runtime.listIntents(), []);
    runtime.observe('recovery.empty-ledger', { synthetic: true });
    runtime.close();

    const restarted = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.deepEqual(restarted.listIntents(), []);
    restarted.close();
  } finally {
    f.cleanup();
  }
});


test('truncates a torn multi-byte UTF-8 suffix at the exact byte boundary', () => {
  const f = fixture();
  try {
    const valid = JSON.stringify({
      type: 'observation',
      observationType: 'recovery.utf8',
      data: { ok: true },
      at: 1
    }) + '\n';
    const validBytes = Buffer.from(valid, 'utf8');
    fs.writeFileSync(f.ledgerPath, Buffer.concat([validBytes, Buffer.from([0xe2, 0x82])]));

    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    runtime.observe('recovery.after-utf8-tail', { ok: true });
    runtime.close();

    const persisted = fs.readFileSync(f.ledgerPath);
    assert.equal(persisted.includes(Buffer.from([0xe2, 0x82])), false);
    const restarted = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath });
    assert.deepEqual(restarted.listIntents(), []);
    restarted.close();
  } finally {
    f.cleanup();
  }
});

[executed on device: ZDH (a567d953-9237-4af2-8bbd-99f530916ce3)]