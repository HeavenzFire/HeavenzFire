import { validatePriceSchedule, calculateQuote } from './pricing.mjs';

export function validateHumanApproval(approval, quote, now = Date.now()) {
  const errors = [];
  if (!Number.isSafeInteger(now)) errors.push('approval clock must be a safe integer timestamp');
  if (!approval || approval.approved !== true) errors.push('Zach approval for checkout integration review is absent');
  if (!approval || approval.action !== 'checkout-integration-review') errors.push('approval action must be checkout-integration-review');
  if (!approval || typeof approval.approvalReference !== 'string' || !approval.approvalReference.trim()) errors.push('approval reference is required');
  const expected = [...new Set((quote?.lines ?? []).map((line) => line.offerId))].sort();
  const supplied = approval?.offerIds;
  if (!Array.isArray(supplied) || supplied.some((id) => typeof id !== 'string') || new Set(supplied).size !== supplied.length) {
    errors.push('approval offer scope must contain unique string IDs');
  } else if (JSON.stringify([...supplied].sort()) !== JSON.stringify(expected)) {
    errors.push('approval offer scope does not match quote');
  }
  const expiry = typeof approval?.expiresAt === 'string' ? Date.parse(approval.expiresAt) : NaN;
  if (!Number.isFinite(expiry) || !Number.isSafeInteger(now) || expiry <= now) errors.push('approval is expired or has invalid expiry');
  return Object.freeze({ valid: errors.length === 0, errors: Object.freeze(errors) });
}

/**
 * Readiness evaluator only. It never creates a payment session or contacts a processor.
 * Approval evidence is caller-supplied and is not cryptographically authenticated here.
 */
export function evaluateCheckout({ items, offers, priceSchedule, merchantConfig, humanApproval, now = Date.now() }) {
  const quote = calculateQuote(items, offers, priceSchedule);
  const priceValidation = validatePriceSchedule(priceSchedule, offers);
  const approvalValidation = validateHumanApproval(humanApproval, quote, now);
  const blockers = [];
  if (!priceValidation.valid) blockers.push(...priceValidation.errors);
  if (!merchantConfig || merchantConfig.enabled !== true) blockers.push('payment merchant is not explicitly enabled');
  if (!merchantConfig || typeof merchantConfig.provider !== 'string' || !merchantConfig.provider.trim()) blockers.push('payment provider is not configured');
  if (!approvalValidation.valid) blockers.push(...approvalValidation.errors);
  return Object.freeze({
    status: blockers.length === 0 ? 'READY_FOR_MANUAL_INTEGRATION_REVIEW' : 'BLOCKED',
    quote, blockers: Object.freeze([...new Set(blockers)]),
    sideEffectsPerformed: false, paymentSessionCreated: false, chargeAttempted: false
  });
}

export function createQuoteDraft({ items, offers, priceSchedule, createdAt = new Date().toISOString() }) {
  const quote = calculateQuote(items, offers, priceSchedule);
  return Object.freeze({
    schemaVersion: 'hf.quote-draft.v1', createdAt, status: 'DRAFT_NOT_SENT',
    currency: quote.currency, lines: quote.lines, subtotalCents: quote.subtotalCents,
    amountDueCents: null, customerDataCollected: false, transmitted: false,
    paymentSessionCreated: false, chargeAttempted: false
  });
}
