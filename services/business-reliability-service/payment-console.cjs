#!/usr/bin/env node
'use strict';
const path = require('node:path');
const { createPaymentLedger } = require('./src/payment-ledger.cjs');

const filePath = process.env.HF_PAYMENT_LEDGER_PATH || path.join(process.cwd(), 'data', 'heavenzfire-receivables.jsonl');
const ledger = createPaymentLedger({ filePath });
const [command, ...args] = process.argv.slice(2);
function usage() {
  process.stderr.write([
    'HeavenzFire local receivables console (single operator; no network access)',
    'Usage:',
    '  node payment-console.cjs issue <invoiceId> <amount> <description> [customerRef]',
    '  node payment-console.cjs list',
    '  node payment-console.cjs intent <invoiceId> <bank_transfer|check|cash> [reference]',
    '  node payment-console.cjs verify <invoiceId> <amount> <evidenceType> <evidenceReference> <verifiedBy> CONFIRM',
    '  node payment-console.cjs receipt <invoiceId>',
    '  node payment-console.cjs summary',
    '',
    'Evidence types: bank_statement, bank_deposit_confirmation, cleared_check, cash_receipt',
    'CONFIRM is an explicit operator assertion that cleared funds were independently checked.',
    'The tool does not connect to a bank, send payment requests, or detect deposits.'
  ].join('\n') + '\n');
}
function output(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }
try {
  if (command === 'issue' && args.length >= 3) {
    output(ledger.issueInvoice({ invoiceId: args[0], amount: Number(args[1]), description: args[2], customerRef: args[3] || null }));
  } else if (command === 'list' && args.length === 0) {
    output(ledger.listInvoices());
  } else if (command === 'intent' && args.length >= 2) {
    output(ledger.recordPaymentIntent({ invoiceId: args[0], method: args[1], reference: args[2] || null }));
  } else if (command === 'verify' && args.length === 6 && args[5] === 'CONFIRM') {
    output(ledger.verifySettlement({
      invoiceId: args[0], amount: Number(args[1]), evidenceType: args[2],
      evidenceReference: args[3], verifiedBy: args[4], operatorConfirmed: true
    }));
  } else if (command === 'receipt' && args.length === 1) {
    const receipt = ledger.getReceipt(args[0]);
    if (!receipt) throw new Error('receipt_unavailable_until_settlement_is_verified');
    output(receipt);
  } else if (command === 'summary' && args.length === 0) {
    output(ledger.getReceivableSummary());
  } else {
    usage();
    process.exitCode = 2;
  }
} catch (error) {
  process.stderr.write(JSON.stringify({ error: error.message }) + '\n');
  process.exitCode = 1;
}
