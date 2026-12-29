'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  createWaveParityLedger, EXIT, TOTAL_DOTS, RECEIPTS_PER_WAVE, canonical, sha256
} = require('./wave-parity-ledger.cjs');

function makeReceipts(count = TOTAL_DOTS) {
  return Array.from({ length: count }, (_, index) => {
    const wave = Math.floor(index / RECEIPTS_PER_WAVE) + 1;
    const withinWave = index % RECEIPTS_PER_WAVE;
    return {
      receiptId: 'receipt-' + String(index + 1).padStart(5, '0'),
      wave,
      shard: Math.floor(withinWave / 100) + 1,
      dot: withinWave % 100 + 1,
      outcome: index % 97 === 0 ? 'failed' : index % 131 === 0 ? 'cancelled' : 'completed'
    };
  });
}

test('complete 10,000-receipt set produces deterministic exact parity and outcome counts', () => {
  const receipts = makeReceipts();
  const first = createWaveParityLedger({ receipts });
  const second = createWaveParityLedger({ receipts: [...receipts].reverse() });
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'PARITY');
  assert.equal(first.exitCode, EXIT.PARITY);
  assert.equal(first.totals.expectedReceipts, 10000);
  assert.equal(first.totals.observedReceipts, 10000);
  assert.equal(first.totals.missingReceipts, 0);
  assert.equal(first.totals.matchingWaves, 10);
  assert.equal(first.totals.mismatchingWaves, 0);
  assert.equal(first.waves.every(row => row.parity === 'MATCH' && row.observedReceipts === 1000), true);
  assert.equal(first.dispatchPerformed, false);
  assert.equal(first.dispatchAuthorized, false);
});

test('missing receipts hold with exact per-wave and aggregate deltas', () => {
  const receipts = makeReceipts().filter(row => !(row.wave === 4 && row.shard === 7 && row.dot === 19));
  const result = createWaveParityLedger({ receipts });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.equal(result.totals.observedReceipts, 9999);
  assert.equal(result.totals.missingReceipts, 1);
  assert.equal(result.totals.mismatchingWaves, 1);
  assert.equal(result.waves[3].missingReceipts, 1);
  assert.deepEqual(result.waves[3].missingSlots, [{ shard: 7, dot: 19 }]);
});

test('duplicate receipt identity or wave-shard-dot slot fails closed deterministically', () => {
  const receipts = makeReceipts(2);
  const duplicateId = { ...receipts[1], receiptId: receipts[0].receiptId };
  const duplicateSlot = { ...receipts[1], receiptId: 'another-receipt' };
  const byId = createWaveParityLedger({ receipts: [receipts[0], duplicateId] });
  const bySlot = createWaveParityLedger({ receipts: [receipts[1], duplicateSlot] });
  assert.equal(byId.verdict, 'FAIL');
  assert.equal(byId.exitCode, EXIT.FAIL);
  assert.equal(byId.duplicates[0].reason, 'duplicate_receipt_id');
  assert.equal(bySlot.duplicates[0].reason, 'duplicate_wave_shard_dot');
});

test('receipt outcome counts are disjoint and sum to observed receipt count', () => {
  const result = createWaveParityLedger({ receipts: makeReceipts() });
  assert.equal(result.totals.completed + result.totals.failed + result.totals.cancelled, 10000);
  for (const wave of result.waves) {
    assert.equal(wave.completed + wave.failed + wave.cancelled, wave.observedReceipts);
  }
});

test('malformed fields and out-of-range coordinates fail closed', () => {
  assert.equal(createWaveParityLedger(null).exitCode, EXIT.FAIL);
  assert.equal(createWaveParityLedger({ receipts: [{ ...makeReceipts(1)[0], wave: 11 }] }).exitCode, EXIT.FAIL);
  assert.equal(createWaveParityLedger({ receipts: [{ ...makeReceipts(1)[0], outcome: 'running' }] }).exitCode, EXIT.FAIL);
  assert.equal(createWaveParityLedger({ receipts: 'not-an-array' }).exitCode, EXIT.FAIL);
});

test('integrity digest covers the canonical report and remains stable', () => {
  const result = createWaveParityLedger({ receipts: makeReceipts(1000) });
  const { integrity, ...payload } = result;
  assert.equal(integrity.algorithm, 'SHA-256');
  assert.equal(integrity.sha256, crypto.createHash('sha256').update(canonical(payload)).digest('hex'));
  assert.equal(integrity.sha256, sha256(payload));
});

test('empty receipt set is a hold with all 10,000 receipts missing', () => {
  const result = createWaveParityLedger({ receipts: [] });
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.equal(result.totals.observedReceipts, 0);
  assert.equal(result.totals.missingReceipts, TOTAL_DOTS);
  assert.equal(result.waves.length, 10);
});

test('CLI executes both 10,000-receipt parity and hold paths with asserted exit codes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-wave-parity-'));
  try {
    const script = path.join(__dirname, 'wave-parity-ledger.cjs');
    const input = path.join(directory, 'receipts.json');
    const receipts = makeReceipts();
    fs.writeFileSync(input, JSON.stringify({ receipts }));
    const parity = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
    });
    assert.equal(parity.status, EXIT.PARITY);
    assert.equal(JSON.parse(parity.stdout).totals.observedReceipts, 10000);

    fs.writeFileSync(input, JSON.stringify({ receipts: receipts.slice(0, 9999) }));
    const hold = spawnSync(process.execPath, [script, '--input', input], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
    });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).totals.missingReceipts, 1);

    assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, EXIT.USAGE);
    assert.equal(spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' }).status, EXIT.PARITY);
    fs.writeFileSync(input, '{');
    assert.equal(spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' }).status, EXIT.OPERATIONAL);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
