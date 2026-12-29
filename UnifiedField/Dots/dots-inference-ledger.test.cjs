'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { createDotsInferenceLedger } = require('./dots-inference-ledger.cjs');

function createLedgerFixture(t) {
  const directory = fs.mkdtempSync(path.join(__dirname, '.inference-ledger-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'ledger.jsonl');
  return { directory, filePath };
}

function recordInput(overrides = {}) {
  return {
    workerId: 'worker-a',
    model: 'local-model',
    phase: 'initial',
    taskId: 'task-1',
    prompt: 'private prompt',
    response: 'private response',
    latencyMs: 3,
    ...overrides
  };
}

test('ledger appends, reopens, preserves the hash chain, and exposes an external checkpoint', t => {
  const { filePath } = createLedgerFixture(t);
  const ledger = createDotsInferenceLedger({ filePath, now: () => 0 });
  const first = ledger.append(recordInput());
  const checkpoint = ledger.getCheckpoint();

  assert.deepEqual(checkpoint, { sequence: 1, headHash: first.hash });
  assert.equal(Object.isFrozen(checkpoint), true);
  assert.equal(fs.readFileSync(filePath, 'utf8').includes('private prompt'), false);

  const reopened = createDotsInferenceLedger({ filePath, checkpoint });
  const second = reopened.append(recordInput({ phase: 'refinement', taskId: 'task-1:refine' }));
  assert.equal(second.sequence, 2);
  assert.equal(second.previousHash, first.hash);
  assert.deepEqual(reopened.getCheckpoint(), { sequence: 2, headHash: second.hash });
});

test('ledger rejects altered schema fields, extra fields, and duplicate JSON keys', t => {
  const { filePath } = createLedgerFixture(t);
  createDotsInferenceLedger({ filePath }).append(recordInput());
  const original = fs.readFileSync(filePath, 'utf8').trimEnd();

  fs.writeFileSync(filePath, original.replace('"promptLength":14', '"promptLength":15') + '\n');
  assert.throws(() => createDotsInferenceLedger({ filePath }), /integrity failure/);

  fs.writeFileSync(filePath, original.replace(/,"hash":/, ',"unexpected":true,"hash":') + '\n');
  assert.throws(() => createDotsInferenceLedger({ filePath }), /integrity failure/);

  const duplicateKey = original.replace('{"sequence":1,', '{"sequence":1,"sequence":1,');
  fs.writeFileSync(filePath, duplicateKey + '\n');
  assert.throws(() => createDotsInferenceLedger({ filePath }), /non-canonical JSON/);
});

test('ledger rejects torn tails and checkpoints that point beyond retained history', t => {
  const { filePath } = createLedgerFixture(t);
  const ledger = createDotsInferenceLedger({ filePath });
  ledger.append(recordInput());
  const firstLine = fs.readFileSync(filePath, 'utf8');
  const firstCheckpoint = ledger.getCheckpoint();
  ledger.append(recordInput({ taskId: 'task-2' }));
  const fullCheckpoint = ledger.getCheckpoint();

  fs.writeFileSync(filePath, firstLine.slice(0, -1));
  assert.throws(() => createDotsInferenceLedger({ filePath }), /torn tail/);

  fs.writeFileSync(filePath, firstLine);
  assert.throws(
    () => createDotsInferenceLedger({ filePath, checkpoint: fullCheckpoint }),
    /checkpoint is ahead/
  );
  assert.doesNotThrow(() => createDotsInferenceLedger({ filePath, checkpoint: firstCheckpoint }));
});

test('stale ledger instances refuse to append over a newer chain head', t => {
  const { filePath } = createLedgerFixture(t);
  const first = createDotsInferenceLedger({ filePath });
  const stale = createDotsInferenceLedger({ filePath });
  first.append(recordInput());
  assert.throws(() => stale.append(recordInput({ taskId: 'task-2' })), /changed since it was opened/);
  assert.equal(fs.readFileSync(filePath, 'utf8').trim().split('\n').length, 1);
});

test('ledger validates record input and trusted checkpoint shape', t => {
  const { filePath } = createLedgerFixture(t);
  assert.throws(() => createDotsInferenceLedger({ filePath, checkpoint: { sequence: 1, headHash: 'bad' } }), /checkpoint is invalid/);
  const ledger = createDotsInferenceLedger({ filePath });
  assert.throws(() => ledger.append(recordInput({ workerId: 'bad id' })), /invalid inference worker id/);
});

test('ledger rejects noncanonical timestamps and unbounded or unsupported identity fields', t => {
  const { filePath } = createLedgerFixture(t);
  const ledger = createDotsInferenceLedger({ filePath, now: () => 0 });
  assert.throws(() => ledger.append(recordInput({ timestamp: 'yesterday' })), /timestamp is invalid/);
  assert.throws(() => ledger.append(recordInput({ timestamp: '2026-02-30T00:00:00.000Z' })), /timestamp is invalid/);
  assert.throws(() => ledger.append(recordInput({ model: 'm'.repeat(129) })), /record is incomplete/);
  assert.throws(() => ledger.append(recordInput({ phase: 'retry-forever' })), /record is incomplete/);
  assert.throws(() => ledger.append(recordInput({ taskId: 't'.repeat(129) })), /record is incomplete/);
  assert.equal(fs.readFileSync(filePath, 'utf8'), '');
});

test('ledger refuses symlink paths', t => {
  const { directory, filePath } = createLedgerFixture(t);
  const target = path.join(directory, 'target.jsonl');
  fs.writeFileSync(target, '');
  fs.symlinkSync(target, filePath);
  assert.throws(() => createDotsInferenceLedger({ filePath }), /regular file/);
});

test('ledger rejects control characters in bounded identity fields', t => {
  const { filePath } = createLedgerFixture(t);
  const ledger = createDotsInferenceLedger({ filePath, now: () => 0 });

  for (const value of ['model\\nname', 'model\\u0000name', 'model\\u007fname']) {
    assert.throws(() => ledger.append(recordInput({ model: value })), /record is incomplete/);
  }
  for (const value of ['task\\rname', 'task\\u001fname', 'task\\u007fname']) {
    assert.throws(() => ledger.append(recordInput({ taskId: value })), /record is incomplete/);
  }
  assert.equal(fs.readFileSync(filePath, 'utf8'), '');
});

test('ledger accepts an exact canonical UTC timestamp with millisecond precision', t => {
  const { filePath } = createLedgerFixture(t);
  const ledger = createDotsInferenceLedger({ filePath });
  const timestamp = '2026-12-29T04:05:00.123Z';

  const record = ledger.append(recordInput({ timestamp }));
  assert.equal(record.timestamp, timestamp);
  assert.equal(record.sequence, 1);
  assert.equal(fs.readFileSync(filePath, 'utf8').endsWith('\\n'), true);
});
