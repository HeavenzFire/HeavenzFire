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


test('process termination at durable event boundaries recovers without duplicate external effects', async () => {
  const { spawnSync } = require('node:child_process');

  async function runScenario(crashPoint) {
    const f = fixture();
    try {
      const sideEffectsPath = path.join(f.dir, 'external-effects.jsonl');
      const child = [
        "const fs = require('node:fs');",
        "const { AdaptiveFieldRuntime } = require(process.env.AFR_MODULE);",
        "const crashPoint = process.env.AFR_CRASH_POINT;",
        "const ledgerPath = process.env.AFR_LEDGER;",
        "const sideEffectsPath = process.env.AFR_SIDE_EFFECTS;",
        "if (['intent_created', 'intent_started', 'intent_completed'].includes(crashPoint)) {",
        "  const originalFsync = fs.fsyncSync;",
        "  fs.fsyncSync = function(fd) {",
        "    originalFsync(fd);",
        "    const lines = fs.readFileSync(ledgerPath, 'utf8').trimEnd().split('\\n');",
        "    const last = JSON.parse(lines[lines.length - 1]);",
        "    if (last.type === crashPoint) process.exit(80);",
        "  };",
        "}",
        "const runtime = new AdaptiveFieldRuntime({ ledgerPath, maxAttempts: 3 });",
        "runtime.registerAgent({ id: 'crash-worker', capabilities: ['crash'], handler: async ({ idempotencyKey }) => {",
        "  const existing = fs.existsSync(sideEffectsPath) ? fs.readFileSync(sideEffectsPath, 'utf8').split('\\n').filter(Boolean) : [];",
        "  if (!existing.includes(idempotencyKey)) fs.appendFileSync(sideEffectsPath, idempotencyKey + '\\n');",
        "  if (crashPoint === 'side_effect') process.exit(83);",
        "  return { ok: true };",
        "} });",
        "runtime.submitIntent({ id: 'crash-boundary-intent', goal: 'Exercise process termination boundary', requires: ['crash'], idempotencyKey: 'crash-boundary-key' });"
      ].join('\n');

      const crashed = spawnSync(process.execPath, ['-e', child], {
        encoding: 'utf8',
        env: {
          ...process.env,
          AFR_MODULE: path.join(__dirname, 'adaptive-field-runtime.cjs'),
          AFR_CRASH_POINT: crashPoint,
          AFR_LEDGER: f.ledgerPath,
          AFR_SIDE_EFFECTS: sideEffectsPath
        }
      });
      assert.equal(crashed.status, crashPoint === 'side_effect' ? 83 : 80, crashed.stderr);

      const recovered = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 3 });
      recovered.registerAgent({
        id: 'recovery-worker',
        capabilities: ['crash'],
        handler: async ({ idempotencyKey }) => {
          const existing = fs.existsSync(sideEffectsPath)
            ? fs.readFileSync(sideEffectsPath, 'utf8').split('\n').filter(Boolean)
            : [];
          if (!existing.includes(idempotencyKey)) {
            fs.appendFileSync(sideEffectsPath, idempotencyKey + '\n');
          }
          return { ok: true };
        }
      });
      await recovered.drain();
      assert.equal(recovered.getIntent('crash-boundary-intent').status, 'completed');
      recovered.close();

      const effects = fs.existsSync(sideEffectsPath)
        ? fs.readFileSync(sideEffectsPath, 'utf8').split('\n').filter(Boolean)
        : [];
      assert.deepEqual(effects, ['crash-boundary-key']);
      const restarted = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 3 });
      assert.equal(restarted.getIntent('crash-boundary-intent').status, 'completed');
      restarted.close();
    } finally {
      f.cleanup();
    }
  }

  for (const point of ['intent_created', 'intent_started', 'side_effect', 'intent_completed']) {
    await runScenario(point);
  }
});


test('concurrent scheduling respects per-agent limits across 50 synthetic intents', async () => {
  const f = fixture();
  try {
    const runtime = new AdaptiveFieldRuntime({ ledgerPath: f.ledgerPath, maxAttempts: 2 });
    const active = new Map();
    const peak = new Map();
    const calls = new Map();
    const makeHandler = id => async ({ intent }) => {
      const current = (active.get(id) || 0) + 1;
      active.set(id, current);
      peak.set(id, Math.max(peak.get(id) || 0, current));
      calls.set(intent.id, (calls.get(intent.id) || 0) + 1);
      await new Promise(resolve => setImmediate(resolve));
      active.set(id, active.get(id) - 1);
      return { worker: id };
    };
    runtime.registerAgent({ id: 'pool-a', capabilities: ['parallel'], maxConcurrent: 4, handler: makeHandler('pool-a') });
    runtime.registerAgent({ id: 'pool-b', capabilities: ['parallel'], maxConcurrent: 3, handler: makeHandler('pool-b') });

    for (let i = 0; i < 50; i++) {
      runtime.submitIntent({
        id: 'parallel-' + String(i).padStart(3, '0'),
        goal: 'Parallel synthetic task ' + i,
        requires: ['parallel'],
        idempotencyKey: 'parallel-key-' + i
      });
    }
    await runtime.drain();

    assert.equal(runtime.listIntents().filter(item => item.status === 'completed').length, 50);
    assert.equal(calls.size, 50);
    assert.equal([...calls.values()].every(count => count === 1), true);
    assert.ok((peak.get('pool-a') || 0) <= 4);
    assert.ok((peak.get('pool-b') || 0) <= 3);
    assert.ok((peak.get('pool-a') || 0) + (peak.get('pool-b') || 0) > 1);
    runtime.close();
  } finally {
    f.cleanup();
  }
});

[executed on device: ZDH (a567d953-9237-4af2-8bbd-99f530916ce3)]