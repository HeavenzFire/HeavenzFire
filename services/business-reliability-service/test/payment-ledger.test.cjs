'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPaymentLedger } = require('../src/payment-ledger.cjs');
function fixture(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-ledger-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return path.join(dir, 'ledger.jsonl'); }
test('invoice stays unpaid until operator verifies cleared settlement evidence', t => {
 const filePath = fixture(t); const ledger = createPaymentLedger({ filePath });
 assert.equal(ledger.issueInvoice({ invoiceId: 'HF-001', amount: 79, description: 'Public Website Journey Review' }).status, 'ISSUED');
 assert.equal(ledger.recordPaymentIntent({ invoiceId: 'HF-001', method: 'bank_transfer', reference: 'invoice HF-001' }).status, 'PAYMENT_PENDING');
 assert.throws(() => ledger.verifySettlement({ invoiceId: 'HF-001', amount: 79, evidenceType: 'bank_statement', evidenceReference: 'statement-line-1', verifiedBy: 'owner' }), /operator_confirmation_required/);
 assert.equal(ledger.getInvoice('HF-001').status, 'PAYMENT_PENDING');
 const paid = ledger.verifySettlement({ invoiceId: 'HF-001', amount: 79, evidenceType: 'bank_statement', evidenceReference: 'statement-line-1', verifiedBy: 'owner', operatorConfirmed: true });
 assert.equal(paid.status, 'PAID'); assert.equal(paid.balanceDue, 0); assert.equal(paid.paidAmount, 79);
});
test('receipt is unavailable before verified settlement and records actual cleared amount after', t => {
 const ledger = createPaymentLedger({ filePath: fixture(t) });
 ledger.issueInvoice({ invoiceId: 'HF-RECEIPT-01', amount: 79, description: 'Public Website Journey Review', customerRef: 'customer-01' });
 assert.equal(ledger.getReceipt('HF-RECEIPT-01'), null);
 ledger.recordPaymentIntent({ invoiceId: 'HF-RECEIPT-01', method: 'bank_transfer', reference: 'HF-RECEIPT-01' });
 ledger.verifySettlement({ invoiceId: 'HF-RECEIPT-01', amount: 79, evidenceType: 'bank_statement', evidenceReference: 'deposit-line-01', verifiedBy: 'owner', operatorConfirmed: true });
 const receipt = ledger.getReceipt('HF-RECEIPT-01');
 assert.equal(receipt.receiptNumber, 'HF-R-HF-RECEIPT-01');
 assert.equal(receipt.amountReceived, 79);
 assert.equal(receipt.netRetained, 79);
 assert.equal(receipt.settlementEvidenceReference, 'deposit-line-01');
 assert.equal(ledger.listReceipts().length, 1);
});
test('receivables summary separates outstanding, pending, gross cleared and refunds', t => {
 const ledger = createPaymentLedger({ filePath: fixture(t) });
 ledger.issueInvoice({ invoiceId: 'HF-SUM-01', amount: 79, description: 'Review' });
 ledger.issueInvoice({ invoiceId: 'HF-SUM-02', amount: 50, description: 'Review' });
 ledger.recordPaymentIntent({ invoiceId: 'HF-SUM-02', method: 'check' });
 ledger.issueInvoice({ invoiceId: 'HF-SUM-03', amount: 25, description: 'Review' });
 ledger.recordPaymentIntent({ invoiceId: 'HF-SUM-03', method: 'cash' });
 ledger.verifySettlement({ invoiceId: 'HF-SUM-03', amount: 25, evidenceType: 'cash_receipt', evidenceReference: 'cash-03', verifiedBy: 'owner', operatorConfirmed: true });
 ledger.recordRefund({ invoiceId: 'HF-SUM-03', amount: 5, evidenceReference: 'refund-03', verifiedBy: 'owner', operatorConfirmed: true });
 assert.deepEqual(ledger.getReceivableSummary(), {
  invoiceCount: 3, outstanding: 79, pending: 50, grossCleared: 25, refundsVerified: 5, netCleared: 20
 });
});
test('ledger supports partial/full refund without exceeding settled amount', t => {
 const filePath = fixture(t); const ledger = createPaymentLedger({ filePath });
 ledger.issueInvoice({ invoiceId: 'HF-002', amount: 79, description: 'Review' });
 ledger.recordPaymentIntent({ invoiceId: 'HF-002', method: 'check' });
 ledger.verifySettlement({ invoiceId: 'HF-002', amount: 79, evidenceType: 'cleared_check', evidenceReference: 'check-cleared-002', verifiedBy: 'owner', operatorConfirmed: true });
 assert.equal(ledger.recordRefund({ invoiceId: 'HF-002', amount: 20, evidenceReference: 'refund-001', verifiedBy: 'owner', operatorConfirmed: true }).status, 'PARTIALLY_REFUNDED');
 assert.throws(() => ledger.recordRefund({ invoiceId: 'HF-002', amount: 60, evidenceReference: 'refund-002', verifiedBy: 'owner', operatorConfirmed: true }), /refund_exceeds_paid_amount/);
 assert.equal(ledger.recordRefund({ invoiceId: 'HF-002', amount: 59, evidenceReference: 'refund-003', verifiedBy: 'owner', operatorConfirmed: true }).status, 'REFUNDED');
});
test('file-backed ledger resumes and verifies append-only hash chain', t => {
 const filePath = fixture(t); let ledger = createPaymentLedger({ filePath });
 ledger.issueInvoice({ invoiceId: 'HF-003', amount: 25, description: 'Review' });
 ledger.recordPaymentIntent({ invoiceId: 'HF-003', method: 'bank_transfer', reference: 'provider-session-abc' });
 ledger = createPaymentLedger({ filePath });
 assert.equal(ledger.getInvoice('HF-003').status, 'PAYMENT_PENDING');
 assert.equal(ledger.getIntegrity().eventCount, 2);
 fs.appendFileSync(filePath, '{"tampered":true}\n');
 assert.throws(() => createPaymentLedger({ filePath }), /ledger_integrity_check_failed/);
});
test('rejects unsupported currencies, payment methods and malformed amounts', t => {
 const ledger = createPaymentLedger({ filePath: fixture(t) });
 assert.throws(() => ledger.issueInvoice({ invoiceId: 'X', amount: 0, description: 'x' }), /positive amount/);
 assert.throws(() => ledger.issueInvoice({ invoiceId: 'X', amount: 79, currency: 'EUR', description: 'x' }), /only USD/);
 ledger.issueInvoice({ invoiceId: 'Y', amount: 79, description: 'x' });
 assert.throws(() => ledger.recordPaymentIntent({ invoiceId: 'Y', method: 'crypto' }), /method must be one of/);
 assert.throws(() => ledger.recordPaymentIntent({ invoiceId: 'Y', method: 'hosted_provider' }), /method must be one of/);
});
