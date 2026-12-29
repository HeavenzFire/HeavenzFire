'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createSlotReceiptLedger, EXIT, sha256, canonical } = require('./slot-receipt-ledger.cjs');

const digest = value => sha256(value);
const receipt = (slotId, index, extra = {}) => ({
  slotId,
  receiptId: 'receipt-' + index,
  attemptId: 'attempt-' + index,
  workerId: 'worker-' + index,
  fencingToken: 1,
  outcome: 'SUCCEEDED',
  nowMs: 1000 + index,
  resultSha256: digest('result-' + index),
  ...extra
});

test('terminal receipts produce deterministic append-only hash-chained events', () => {
  const commands = [receipt('slot-A', 1), receipt('slot-B', 2, { outcome: 'FAILED' })];
  const first = createSlotReceiptLedger({ commands });
  const second = createSlotReceiptLedger({ commands });
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'GO');
  assert.deepEqual(first.receipts.map(item => item.outcome), ['SUCCEEDED', 'FAILED']);
  assert.equal(first.events.length, 2);
  for (let index = 0; index < first.events.length; index++) {
    const { eventHash, ...payload } = first.events[index];
    assert.equal(first.events[index].sequence, index + 1);
    assert.equal(first.events[index].previousHash, index ? first.events[index - 1].eventHash : '0'.repeat(64));
    assert.equal(eventHash, sha256(payload));
  }
});

test('same receipt ID and payload is idempotent even when retry time differs', () => {
  const original = receipt('slot-A', 1);
  const retry = { ...original, nowMs: 2000 };
  const result = createSlotReceiptLedger({ commands: [original, retry] });
  assert.equal(result.verdict, 'GO');
  assert.deepEqual(result.results.map(item => item.decision), ['GO', 'IDEMPOTENT']);
  assert.equal(result.counts.accepted, 1);
  assert.equal(result.counts.events, 1);
  assert.equal(result.counts.idempotent, 1);
});

test('a different terminal receipt cannot overwrite a completed slot', () => {
  const result = createSlotReceiptLedger({ commands: [
    receipt('slot-A', 1),
    receipt('slot-A', 2, { outcome: 'FAILED' })
  ] });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.equal(result.receipts.length, 1);
  assert.equal(result.receipts[0].outcome, 'SUCCEEDED');
  assert.equal(result.results[1].reason, 'terminal_receipt_is_immutable');
});

test('receipt ID reuse with a different payload fails closed', () => {
  const first = receipt('slot-A', 1);
  const second = { ...first, slotId: 'slot-B', outcome: 'FAILED' };
  const result = createSlotReceiptLedger({ commands: [first, second] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.equal(result.errors.includes('receipt_id_reused_' + first.receiptId), true);
});

test('invalid outcome, digest, identifier, and regressed clock fail closed', () => {
  const result = createSlotReceiptLedger({ commands: [
    receipt('slot-seed', 0),
    receipt('slot-A', 1, { outcome: 'RUNNING' }),
    receipt('slot-B', 2, { resultSha256: 'bad' }),
    receipt('slot-C', 3, { nowMs: 999 })
  ] });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.equal(result.errors.length, 3);
});

test('all four terminal outcomes are counted without implying dispatch', () => {
  const outcomes = ['SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED'];
  const result = createSlotReceiptLedger({ commands: outcomes.map((outcome, index) =>
    receipt('slot-' + index, index, { outcome })
  ) });
  assert.equal(result.verdict, 'GO');
  assert.deepEqual(result.counts.outcomes, { SUCCEEDED: 1, FAILED: 1, CANCELLED: 1, EXPIRED: 1 });
  assert.equal(result.planOnly, true);
  assert.equal(result.dispatchPerformed, false);
  assert.equal(result.dispatchAuthorized, false);
});

test('10,000 unique slots accept exactly one terminal receipt each', () => {
  const commands = Array.from({ length: 10000 }, (_, index) =>
    receipt('slot-' + String(index).padStart(5, '0'), index)
  );
  const result = createSlotReceiptLedger({ commands });
  assert.equal(result.verdict, 'GO');
  assert.equal(result.exitCode, EXIT.GO);
  assert.equal(result.counts.commands, 10000);
  assert.equal(result.counts.accepted, 10000);
  assert.equal(result.counts.events, 10000);
  assert.equal(result.receipts.length, 10000);
  assert.equal(result.events[9999].sequence, 10000);
  const { integrity, ...payload } = result;
  assert.equal(integrity.sha256, sha256(canonical(payload)));
});

test('CLI executes 10,000-command GO and terminal-conflict HOLD paths', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-slot-receipt-'));
  try {
    const script = path.join(__dirname, 'slot-receipt-ledger.cjs');
    const input = path.join(directory, 'request.json');
    const commands = Array.from({ length: 10000 }, (_, index) =>
      receipt('slot-' + String(index).padStart(5, '0'), index)
    );
    fs.writeFileSync(input, JSON.stringify({ commands }));
    const go = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
    });
    assert.equal(go.status, EXIT.GO);
    assert.equal(JSON.parse(go.stdout).counts.accepted, 10000);

    const holdCommands = commands.slice(0, 9999);
    holdCommands.push(receipt('slot-00000', 10000, { outcome: 'FAILED' }));
    fs.writeFileSync(input, JSON.stringify({ commands: holdCommands }));
    const hold = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
    });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).counts.accepted, 9999);

    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, EXIT.USAGE);
    assert.equal(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status, EXIT.GO);
    fs.writeFileSync(input, '{');
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.OPERATIONAL);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
