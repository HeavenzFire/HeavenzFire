'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { renderInvoiceHtml, loadPaymentInstructions } = require('../src/invoice-renderer.cjs');

const cli = path.join(__dirname, '..', 'payment-console.cjs');
function run(filePath, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HF_PAYMENT_LEDGER_PATH: filePath, HF_PAYMENT_INSTRUCTIONS_PATH: path.join(path.dirname(filePath), 'instructions.local.json') }
  });
}
test('invoice HTML renders ledger state, escapes untrusted fields and never claims settlement early', () => {
  const html = renderInvoiceHtml({
    invoiceId: 'HF-HTML-01', status: 'ISSUED', currency: 'USD', amount: 79,
    paidAmount: 0, balanceDue: 79, createdAt: '2026-12-20',
    description: '<img src=x onerror=alert(1)>', customerRef: 'customer & 1'
  });
  assert.match(html, /UNPAID/);
  assert.match(html, /Balance due/);
  assert.match(html, /Contact the issuer for verified payment instructions/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
test('local instruction file is validated and safely rendered as text', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-invoice-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = path.join(dir, 'instructions.local.json');
  fs.writeFileSync(config, JSON.stringify({ payeeName: 'HeavenzFire', paymentInstructions: 'Use the account details supplied separately.', contact: 'billing@example.invalid' }));
  const instructions = loadPaymentInstructions(config);
  const html = renderInvoiceHtml({ invoiceId: 'A', status: 'ISSUED', amount: 10, balanceDue: 10, currency: 'USD', description: 'Work' }, instructions);
  assert.match(html, /Use the account details supplied separately\./);
  assert.match(html, /billing@example\.invalid/);
  fs.writeFileSync(config, JSON.stringify({ accountNumber: 'do-not-allow' }));
  assert.throws(() => loadPaymentInstructions(config), /unsupported payment instruction field/);
});
test('CLI exports an invoice from the ledger without marking it paid and refuses overwrite', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-invoice-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ledger = path.join(dir, 'ledger.jsonl');
  const htmlPath = path.join(dir, 'invoice.html');
  let r = run(ledger, 'issue', 'HF-HTML-CLI', '79', 'Review', 'client-01');
  assert.equal(r.status, 0, r.stderr);
  r = run(ledger, 'invoice', 'HF-HTML-CLI', htmlPath);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'ISSUED');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.match(html, /UNPAID/);
  assert.match(html, /79\.00/);
  r = run(ledger, 'invoice', 'HF-HTML-CLI', htmlPath);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /EEXIST/);
});
test('invoice status distinguishes pending, paid and refunded ledger states', () => {
  const base = { invoiceId: 'HF-STATUS', currency: 'USD', amount: 79, paidAmount: 79, balanceDue: 0, description: 'Review' };
  assert.match(renderInvoiceHtml({ ...base, status: 'PAYMENT_PENDING' }), /PAYMENT PENDING/);
  assert.match(renderInvoiceHtml({ ...base, status: 'PAID' }), />PAID</);
  assert.match(renderInvoiceHtml({ ...base, status: 'PARTIALLY_REFUNDED' }), /PARTIALLY REFUNDED/);
  assert.match(renderInvoiceHtml({ ...base, status: 'REFUNDED' }), />REFUNDED</);
});
