'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  createWaveAdmissionLedger, EXIT, TOTAL_DOTS, DOTS_PER_WAVE, canonical
} = require('./wave-admission-ledger.cjs');

const receipt = {
  inferenceId: 'fixture-inference-001',
  provider: 'local-fixture',
  inferenceCount: 1,
  assignmentCount: 10000,
  resultSha256: 'a'.repeat(64),
  status: 'completed'
};

test('default plan deterministically admits all ten waves within capacity 10000', () => {
  const first = createWaveAdmissionLedger();
  const second = createWaveAdmissionLedger();
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'ADMIT');
  assert.equal(first.exitCode, EXIT.ADMIT);
  assert.equal(first.cohort.totalDots, TOTAL_DOTS);
  assert.equal(first.ledger.length, 10);
  assert.equal(first.ledger.every(row => row.decision === 'admit'), true);
  assert.equal(first.accounting.admittedDots, 10000);
  assert.equal(first.accounting.deferredDots, 0);
  assert.equal(first.capacity.reservedDots, 10000);
  assert.equal(first.capacity.remainingDots, 0);
  assert.equal(first.dispatchPerformed, false);
});

test('capacity 2500 admits two complete waves and defers eight without partial admission', () => {
  const result = createWaveAdmissionLedger({ capacityDots: 2500 });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.deepEqual(result.ledger.map(row => row.decision), [
    'admit', 'admit', 'defer', 'defer', 'defer', 'defer', 'defer', 'defer', 'defer', 'defer'
  ]);
  assert.equal(result.accounting.admittedDots, 2000);
  assert.equal(result.accounting.deferredDots, 8000);
  assert.equal(result.capacity.remainingDots, 500);
});

test('explicit occupied capacity reduces admission budget and is attributed', () => {
  const result = createWaveAdmissionLedger({
    capacityDots: 10000,
    observedCapacity: { occupiedDots: 8500, source: 'fixture-queue-snapshot' }
  });
  assert.equal(result.accounting.admittedWaves, 1);
  assert.equal(result.accounting.deferredWaves, 9);
  assert.equal(result.capacity.availableDots, 1500);
  assert.equal(result.capacity.observedCapacitySupplied, true);
  assert.equal(result.capacity.observedCapacitySource, 'fixture-queue-snapshot');
});

test('capacity zero defers every wave and negative or excessive capacity fails closed', () => {
  const zero = createWaveAdmissionLedger({ capacityDots: 0 });
  assert.equal(zero.accounting.admittedWaves, 0);
  assert.equal(zero.accounting.deferredWaves, 10);
  assert.equal(zero.exitCode, EXIT.HOLD);
  assert.equal(createWaveAdmissionLedger({ capacityDots: -1 }).exitCode, EXIT.FAIL);
  assert.equal(createWaveAdmissionLedger({ capacityDots: 10001 }).exitCode, EXIT.FAIL);
});

test('inference is zero unless a valid explicit receipt is supplied', () => {
  const absent = createWaveAdmissionLedger();
  const observed = createWaveAdmissionLedger({ inferenceReceipt: receipt });
  assert.equal(absent.accounting.inferenceCount, 0);
  assert.equal(absent.accounting.assignmentCount, 0);
  assert.equal(absent.accounting.inferenceReceiptSupplied, false);
  assert.equal(observed.accounting.inferenceCount, 1);
  assert.equal(observed.accounting.assignmentCount, 10000);
  assert.equal(observed.accounting.inferenceReceiptSupplied, true);
  assert.match(observed.accounting.inferenceDigest, /^[a-f0-9]{64}$/);
});

test('invalid inference and malformed observed capacity fail closed', () => {
  assert.equal(createWaveAdmissionLedger({ inferenceReceipt: { ...receipt, inferenceCount: -1 } }).exitCode, EXIT.FAIL);
  assert.equal(createWaveAdmissionLedger({
    observedCapacity: { occupiedDots: 4 }
  }).exitCode, EXIT.FAIL);
});

test('ledger rows preserve fixed wave/shard geometry and deterministic capacity arithmetic', () => {
  const result = createWaveAdmissionLedger({ capacityDots: DOTS_PER_WAVE * 3 });
  for (let i = 0; i < 10; i++) {
    const row = result.ledger[i];
    assert.equal(row.sequence, i + 1);
    assert.equal(row.wave, i + 1);
    assert.equal(row.shardCount, 10);
    assert.equal(row.requestedDots, DOTS_PER_WAVE);
    assert.equal(row.dispatched, false);
  }
  assert.equal(result.ledger[0].availableBefore, 3000);
  assert.equal(result.ledger[2].availableAfter, 0);
});

test('integrity digest covers the canonical complete report', () => {
  const result = createWaveAdmissionLedger({ capacityDots: 4000, inferenceReceipt: receipt });
  const { integrity, ...payload } = result;
  assert.equal(integrity.algorithm, 'SHA-256');
  assert.equal(integrity.sha256, require('node:crypto').createHash('sha256').update(canonical(payload)).digest('hex'));
});

test('CLI usage and operational exit codes are stable and do not dispatch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wave-admission-ledger-'));
  try {
    const script = path.join(__dirname, 'wave-admission-ledger.cjs');
    const usage = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(usage.status, EXIT.USAGE);
    const input = path.join(dir, 'bad.json');
    fs.writeFileSync(input, '{');
    const operational = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' });
    assert.equal(operational.status, EXIT.OPERATIONAL);
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, EXIT.ADMIT);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
