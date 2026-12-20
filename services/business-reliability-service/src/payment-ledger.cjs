'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const METHODS = new Set(['bank_transfer', 'check', 'cash']);
const EVIDENCE = new Set(['bank_statement', 'bank_deposit_confirmation', 'cleared_check', 'cash_receipt']);
const GENESIS = '0'.repeat(64);

function cents(value, name = 'amount') {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || Math.round(n * 100) !== n * 100) {
    throw new TypeError(`${name} must be a positive amount with no more than two decimal places`);
  }
  return Math.round(n * 100);
}
function money(value) { return Math.round(value) / 100; }
function requiredText(value, name, max = 180) {
  const s = String(value ?? '').trim();
  if (!s || s.length > max) throw new TypeError(`${name} is required (max ${max} characters)`);
  return s;
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function hashEvent(event) {
  const { hash, ...body } = event;
  return crypto.createHash('sha256').update(canonical(body)).digest('hex');
}

function createPaymentLedger({ filePath, now = () => new Date().toISOString() } = {}) {
  if (!filePath) throw new TypeError('filePath is required; the ledger must be stored locally by the operator');
  const absolutePath = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  if (!fs.existsSync(absolutePath)) fs.writeFileSync(absolutePath, '', { flag: 'wx' });
  const invoices = new Map();
  const events = [];
  let previousHash = GENESIS;

  function apply(event, replay = false) {
    const inv = invoices.get(event.invoiceId);
    switch (event.type) {
      case 'INVOICE_ISSUED':
        if (inv) throw new Error('duplicate_invoice');
        invoices.set(event.invoiceId, {
          invoiceId: event.invoiceId, amountCents: event.amountCents, currency: event.currency,
          description: event.description, customerRef: event.customerRef, status: 'ISSUED',
          paymentMethod: null, paidCents: 0, refundedCents: 0, createdAt: event.at,
          paidAt: null, verification: null
        });
        break;
      case 'PAYMENT_PENDING':
        if (!inv || !['ISSUED', 'PAYMENT_PENDING'].includes(inv.status)) throw new Error('invoice_not_payable');
        if (event.amountCents !== inv.amountCents) throw new Error('payment_amount_mismatch');
        inv.status = 'PAYMENT_PENDING'; inv.paymentMethod = event.method; inv.paymentReference = event.reference;
        break;
      case 'PAYMENT_VERIFIED':
        if (!inv || inv.status !== 'PAYMENT_PENDING') throw new Error('payment_not_pending');
        inv.status = 'PAID'; inv.paidCents = event.amountCents; inv.paidAt = event.at; inv.verification = event.verification;
        break;
      case 'REFUND_RECORDED':
        if (!inv || !['PAID', 'PARTIALLY_REFUNDED'].includes(inv.status)) throw new Error('invoice_not_refundable');
        if (inv.refundedCents + event.amountCents > inv.paidCents) throw new Error('refund_exceeds_paid_amount');
        inv.refundedCents += event.amountCents;
        inv.status = inv.refundedCents === inv.paidCents ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        break;
      case 'INVOICE_VOIDED':
        if (!inv || !['ISSUED', 'PAYMENT_PENDING'].includes(inv.status)) throw new Error('invoice_not_voidable');
        inv.status = 'VOID';
        break;
      default: throw new Error(`unknown_event_type:${event.type}`);
    }
    if (!replay) events.push(event);
  }

  const lines = fs.readFileSync(absolutePath, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    const event = JSON.parse(line);
    if (event.previousHash !== previousHash || event.hash !== hashEvent(event)) throw new Error('ledger_integrity_check_failed');
    apply(event, true);
    events.push(event);
    previousHash = event.hash;
  }

  function append(type, invoiceId, data = {}) {
    const body = { sequence: events.length + 1, type, invoiceId, at: now(), previousHash, ...data };
    const event = { ...body, hash: hashEvent(body) };
    const fd = fs.openSync(absolutePath, 'a');
    try { fs.writeSync(fd, JSON.stringify(event) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    apply(event);
    previousHash = event.hash;
    return event;
  }

  return Object.freeze({
    issueInvoice(input = {}) {
      const invoiceId = requiredText(input.invoiceId, 'invoiceId', 80);
      if (invoices.has(invoiceId)) throw new Error('duplicate_invoice');
      const amountCents = cents(input.amount);
      const currency = String(input.currency || 'USD').toUpperCase();
      if (currency !== 'USD') throw new TypeError('only USD is enabled in this initial ledger');
      const description = requiredText(input.description, 'description', 240);
      const customerRef = input.customerRef == null ? null : requiredText(input.customerRef, 'customerRef', 100);
      append('INVOICE_ISSUED', invoiceId, { amountCents, currency, description, customerRef });
      return this.getInvoice(invoiceId);
    },
    recordPaymentIntent(input = {}) {
      const invoiceId = requiredText(input.invoiceId, 'invoiceId', 80);
      const inv = invoices.get(invoiceId);
      if (!inv || !['ISSUED', 'PAYMENT_PENDING'].includes(inv.status)) throw new Error('invoice_not_payable');
      if (!METHODS.has(input.method)) throw new TypeError(`method must be one of: ${[...METHODS].join(', ')}`);
      const reference = input.reference == null ? null : requiredText(input.reference, 'reference', 120);
      append('PAYMENT_PENDING', invoiceId, { amountCents: inv.amountCents, method: input.method, reference });
      return this.getInvoice(invoiceId);
    },
    verifySettlement(input = {}) {
      const invoiceId = requiredText(input.invoiceId, 'invoiceId', 80);
      const inv = invoices.get(invoiceId);
      if (!inv || inv.status !== 'PAYMENT_PENDING') throw new Error('payment_not_pending');
      const amountCents = cents(input.amount, 'verified amount');
      if (amountCents !== inv.amountCents) throw new Error('payment_amount_mismatch');
      const evidenceType = input.evidenceType;
      if (!EVIDENCE.has(evidenceType)) throw new TypeError(`evidenceType must be one of: ${[...EVIDENCE].join(', ')}`);
      const verification = Object.freeze({
        evidenceType,
        evidenceReference: requiredText(input.evidenceReference, 'evidenceReference', 160),
        verifiedBy: requiredText(input.verifiedBy, 'verifiedBy', 100),
        verifiedAt: now(),
        operatorConfirmed: input.operatorConfirmed === true
      });
      if (!verification.operatorConfirmed) throw new Error('operator_confirmation_required');
      append('PAYMENT_VERIFIED', invoiceId, { amountCents, verification });
      return this.getInvoice(invoiceId);
    },
    recordRefund(input = {}) {
      const invoiceId = requiredText(input.invoiceId, 'invoiceId', 80);
      const inv = invoices.get(invoiceId);
      if (!inv || !['PAID', 'PARTIALLY_REFUNDED'].includes(inv.status)) throw new Error('invoice_not_refundable');
      const amountCents = cents(input.amount, 'refund amount');
      if (inv.refundedCents + amountCents > inv.paidCents) throw new Error('refund_exceeds_paid_amount');
      const evidenceReference = requiredText(input.evidenceReference, 'evidenceReference', 160);
      const verifiedBy = requiredText(input.verifiedBy, 'verifiedBy', 100);
      if (input.operatorConfirmed !== true) throw new Error('operator_confirmation_required');
      append('REFUND_RECORDED', invoiceId, { amountCents, evidenceReference, verifiedBy });
      return this.getInvoice(invoiceId);
    },
    voidInvoice(invoiceId) {
      invoiceId = requiredText(invoiceId, 'invoiceId', 80);
      const inv = invoices.get(invoiceId);
      if (!inv || !['ISSUED', 'PAYMENT_PENDING'].includes(inv.status)) throw new Error('invoice_not_voidable');
      append('INVOICE_VOIDED', invoiceId);
      return this.getInvoice(invoiceId);
    },
    getInvoice(invoiceId) {
      const inv = invoices.get(invoiceId);
      if (!inv) return null;
      return Object.freeze({ ...inv, amount: money(inv.amountCents), paidAmount: money(inv.paidCents), refundedAmount: money(inv.refundedCents), balanceDue: money(inv.amountCents - inv.paidCents) });
    },
    listInvoices() { return [...invoices.keys()].map(id => this.getInvoice(id)); },
    getReceipt(invoiceId) {
      const inv = invoices.get(requiredText(invoiceId, 'invoiceId', 80));
      if (!inv || !['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(inv.status)) return null;
      const settlement = events.find(event => event.invoiceId === inv.invoiceId && event.type === 'PAYMENT_VERIFIED');
      if (!settlement) throw new Error('settlement_event_missing');
      return Object.freeze({
        receiptNumber: 'HF-R-' + inv.invoiceId,
        invoiceId: inv.invoiceId,
        issuedAt: inv.paidAt,
        currency: inv.currency,
        description: inv.description,
        customerRef: inv.customerRef,
        amountReceived: money(inv.paidCents),
        amountRefunded: money(inv.refundedCents),
        netRetained: money(inv.paidCents - inv.refundedCents),
        settlementEvidenceType: settlement.verification.evidenceType,
        settlementEvidenceReference: settlement.verification.evidenceReference,
        verifiedBy: settlement.verification.verifiedBy,
        settlementEventHash: settlement.hash,
        status: inv.status
      });
    },
    listReceipts() { return [...invoices.keys()].map(id => this.getReceipt(id)).filter(Boolean); },
    getReceivableSummary() {
      let issuedCents = 0, pendingCents = 0, paidCents = 0, refundedCents = 0;
      for (const inv of invoices.values()) {
        if (['ISSUED', 'PAYMENT_PENDING'].includes(inv.status)) issuedCents += inv.amountCents;
        if (inv.status === 'PAYMENT_PENDING') pendingCents += inv.amountCents;
        paidCents += inv.paidCents;
        refundedCents += inv.refundedCents;
      }
      return Object.freeze({
        invoiceCount: invoices.size,
        outstanding: money(issuedCents - pendingCents),
        pending: money(pendingCents),
        grossCleared: money(paidCents),
        refundsVerified: money(refundedCents),
        netCleared: money(paidCents - refundedCents)
      });
    },
    listEvents() { return events.map(event => Object.freeze({ ...event })); },
    getIntegrity() { return Object.freeze({ valid: true, eventCount: events.length, headHash: previousHash }); }
  });
}

module.exports = Object.freeze({ createPaymentLedger, METHODS: Object.freeze([...METHODS]), EVIDENCE: Object.freeze([...EVIDENCE]) });
