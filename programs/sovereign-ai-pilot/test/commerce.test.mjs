import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, getOffer } from '../src/catalog.mjs';
import { calculateLineItem, calculateQuote, validatePriceSchedule } from '../src/pricing.mjs';
import { createQuoteDraft, evaluateCheckout } from '../src/checkout-policy.mjs';

const approvedSchedule = {
  currency: 'USD', approvalStatus: 'approved', approvalReference: 'ZACH-PRICE-APPROVAL-TEST',
  prices: Object.fromEntries(catalog.map((offer, index) => [offer.id, { unitAmountCents: (index + 1) * 12500, approved: true }]))
};

test('catalog has four uniquely identified quote-first offers', () => {
  assert.equal(catalog.length, 4);
  assert.equal(new Set(catalog.map((x) => x.id)).size, 4);
  assert.ok(catalog.every((x) => x.status === 'draft' && x.pricingMode === 'quote'));
});

test('all live catalog prices are intentionally unset, not free', () => {
  assert.ok(catalog.every((x) => x.unitAmountCents === null && x.priceApproved === false));
});

test('required offer names include Sovereign AI Pilot and the three Great Work offers', () => {
  assert.deepEqual(catalog.map((x) => x.name), [
    'Sovereign AI Pilot', 'Great Work Reliability Audit', 'Unified Mesh Offline Bridge', 'System Resilience Testing'
  ]);
});

test('getOffer returns a known offer and null for unknown identifiers', () => {
  assert.equal(getOffer('sovereign-ai-pilot').name, 'Sovereign AI Pilot');
  assert.equal(getOffer('unknown'), null);
});

test('unapproved schedule fails closed', () => {
  const result = validatePriceSchedule({ ...approvedSchedule, approvalStatus: 'draft' }, catalog);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('price schedule is not approved'));
});

test('missing approval reference fails closed', () => {
  const { approvalReference, ...withoutReference } = approvedSchedule;
  assert.equal(validatePriceSchedule(withoutReference, catalog).valid, false);
});

test('missing any offer price fails closed', () => {
  const prices = { ...approvedSchedule.prices };
  delete prices[catalog[0].id];
  assert.equal(validatePriceSchedule({ ...approvedSchedule, prices }, catalog).valid, false);
});

test('fractional cent prices are rejected', () => {
  const prices = { ...approvedSchedule.prices, [catalog[0].id]: { unitAmountCents: 12.5, approved: true } };
  assert.equal(validatePriceSchedule({ ...approvedSchedule, prices }, catalog).valid, false);
});

test('negative prices are rejected', () => {
  const prices = { ...approvedSchedule.prices, [catalog[0].id]: { unitAmountCents: -1, approved: true } };
  assert.equal(validatePriceSchedule({ ...approvedSchedule, prices }, catalog).valid, false);
});

test('unapproved individual price is rejected', () => {
  const prices = { ...approvedSchedule.prices, [catalog[0].id]: { unitAmountCents: 1, approved: false } };
  assert.equal(validatePriceSchedule({ ...approvedSchedule, prices }, catalog).valid, false);
});

test('non-USD currency is rejected', () => {
  assert.equal(validatePriceSchedule({ ...approvedSchedule, currency: 'EUR' }, catalog).valid, false);
});

test('unpriced offer returns null totals rather than zero', () => {
  const line = calculateLineItem(catalog[0], 2, null);
  assert.equal(line.priced, false);
  assert.equal(line.lineAmountCents, null);
});

test('line item refuses a price under a globally unapproved schedule', () => {
  const draftSchedule = { ...approvedSchedule, approvalStatus: 'draft' };
  const line = calculateLineItem(catalog[0], 1, draftSchedule);
  assert.equal(line.priced, false);
  assert.equal(line.lineAmountCents, null);
});

test('line item refuses a schedule with a missing approval reference', () => {
  const { approvalReference, ...schedule } = approvedSchedule;
  const line = calculateLineItem(catalog[0], 1, schedule);
  assert.equal(line.priced, false);
});

test('approved line item uses integer-cent arithmetic', () => {
  const line = calculateLineItem(catalog[0], 3, approvedSchedule);
  assert.equal(line.unitAmountCents, 12500);
  assert.equal(line.lineAmountCents, 37500);
});

test('line item rejects a total beyond the safe integer range', () => {
  const prices = { ...approvedSchedule.prices, [catalog[0].id]: { unitAmountCents: Number.MAX_SAFE_INTEGER, approved: true } };
  assert.throws(() => calculateLineItem(catalog[0], 2, { ...approvedSchedule, prices }), /safe integer/);
});

test('quantity zero is rejected', () => {
  assert.throws(() => calculateLineItem(catalog[0], 0, approvedSchedule), RangeError);
});

test('quantity above 99 is rejected', () => {
  assert.throws(() => calculateLineItem(catalog[0], 100, approvedSchedule), RangeError);
});

test('fractional quantity is rejected', () => {
  assert.throws(() => calculateLineItem(catalog[0], 1.5, approvedSchedule), RangeError);
});

test('unknown offer in quote is rejected', () => {
  assert.throws(() => calculateQuote([{ offerId: 'unknown', quantity: 1 }], catalog, approvedSchedule), /unknown offer/);
});

test('quote totals remain null when any selected offer is unpriced', () => {
  const quote = calculateQuote([{ offerId: catalog[0].id, quantity: 1 }], catalog, null);
  assert.equal(quote.status, 'quote-required');
  assert.equal(quote.subtotalCents, null);
});

test('quote subtotal is deterministic for approved prices', () => {
  const quote = calculateQuote([{ offerId: catalog[0].id, quantity: 2 }, { offerId: catalog[1].id, quantity: 1 }], catalog, approvedSchedule);
  assert.equal(quote.subtotalCents, 50000);
  assert.equal(quote.status, 'priced-draft');
});

test('checkout is blocked without a price schedule and merchant activation', () => {
  const result = evaluateCheckout({ items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.paymentSessionCreated, false);
  assert.equal(result.chargeAttempted, false);
});

test('checkout requires explicit merchant config and Zach approval', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: false }
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('Zach approval for checkout integration review is absent'));
});

test('fully configured state reports readiness only; no payment action occurs', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: {
      approved: true, action: 'checkout-integration-review',
      approvalReference: 'ZACH-EXPLICIT-APPROVAL',
      offerIds: [catalog[0].id],
      expiresAt: '2026-12-14T00:00:00.000Z'
    },
    now: Date.parse('2026-12-13T00:00:00.000Z')
  });
  assert.equal(result.status, 'READY_FOR_MANUAL_INTEGRATION_REVIEW');
  assert.equal(result.sideEffectsPerformed, false);
  assert.equal(result.paymentSessionCreated, false);
  assert.equal(result.chargeAttempted, false);
});

test('quote draft is explicitly unsent and collects no customer data', () => {
  const draft = createQuoteDraft({ items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog, createdAt: '2026-12-13T00:00:00.000Z' });
  assert.equal(draft.status, 'DRAFT_NOT_SENT');
  assert.equal(draft.transmitted, false);
  assert.equal(draft.customerDataCollected, false);
  assert.equal(draft.amountDueCents, null);
});

test('quote requires at least one item', () => {
  assert.throws(() => calculateQuote([], catalog, approvedSchedule), RangeError);
});


test('checkout approval must bind the exact selected offer scope', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: true, action: 'checkout-integration-review', approvalReference: 'ZACH-SCOPE-TEST', offerIds: [catalog[1].id], expiresAt: '2026-12-14T00:00:00.000Z' },
    now: Date.parse('2026-12-13T00:00:00.000Z')
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('approval offer scope does not match quote'));
});

test('checkout approval with wrong action is rejected', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: true, action: 'publish-store', approvalReference: 'ZACH-WRONG-ACTION', offerIds: [catalog[0].id], expiresAt: '2026-12-14T00:00:00.000Z' },
    now: Date.parse('2026-12-13T00:00:00.000Z')
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('approval action must be checkout-integration-review'));
});

test('expired checkout approval fails closed', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: true, action: 'checkout-integration-review', approvalReference: 'ZACH-EXPIRED', offerIds: [catalog[0].id], expiresAt: '2026-12-12T00:00:00.000Z' },
    now: Date.parse('2026-12-13T00:00:00.000Z')
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('approval is expired or has invalid expiry'));
});

test('checkout approval rejects duplicate offer IDs', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: true, action: 'checkout-integration-review', approvalReference: 'ZACH-DUPLICATE-SCOPE', offerIds: [catalog[0].id, catalog[0].id], expiresAt: '2026-12-14T00:00:00.000Z' },
    now: Date.parse('2026-12-13T00:00:00.000Z')
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('approval offer scope must contain unique string IDs'));
});

test('checkout approval requires a valid injected clock', () => {
  const result = evaluateCheckout({
    items: [{ offerId: catalog[0].id, quantity: 1 }], offers: catalog,
    priceSchedule: approvedSchedule,
    merchantConfig: { enabled: true, provider: 'example' },
    humanApproval: { approved: true, action: 'checkout-integration-review', approvalReference: 'ZACH-CLOCK-TEST', offerIds: [catalog[0].id], expiresAt: '2026-12-14T00:00:00.000Z' },
    now: NaN
  });
  assert.equal(result.status, 'BLOCKED');
  assert.ok(result.blockers.includes('approval clock must be a safe integer timestamp'));
});
