'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const cli = path.join(__dirname, '..', 'payment-console.cjs');
function run(filePath, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HF_PAYMENT_LEDGER_PATH: filePath }
  });
}
test('local receivables CLI issues invoice, records intent, verifies funds and emits receipt', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-payment-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'ledger.jsonl');
  let r = run(filePath, 'issue', 'HF-CLI-01', '79', 'Public Website Journey Review', 'customer-01');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'ISSUED');

  r = run(filePath, 'receipt', 'HF-CLI-01');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /receipt_unavailable_until_settlement_is_verified/);

  r = run(filePath, 'intent', 'HF-CLI-01', 'bank_transfer', 'HF-CLI-01');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'PAYMENT_PENDING');

  r = run(filePath, 'verify', 'HF-CLI-01', '79', 'bank_deposit_confirmation', 'deposit-001', 'owner', 'CONFIRM');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'PAID');

  r = run(filePath, 'receipt', 'HF-CLI-01');
  assert.equal(r.status, 0, r.stderr);
  const receipt = JSON.parse(r.stdout);
  assert.equal(receipt.amountReceived, 79);
  assert.equal(receipt.settlementEvidenceReference, 'deposit-001');

  r = run(filePath, 'summary');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).netCleared, 79);
});
