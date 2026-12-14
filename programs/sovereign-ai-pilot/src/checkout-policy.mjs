import { validatePriceSchedule, calculateQuote } from './pricing.mjs';

/**
 * Readiness evaluator only. It does not create a payment session, contact a
 * processor, submit a form, send email, publish content, or charge a customer.
 */
export function evaluateCheckout({ items, offers, priceSchedule, merchantConfig, humanApproval }) {
  const quote = calculateQuote(items, offers, priceSchedule);
  const priceValidation = validatePriceSchedule(priceSchedule, offers);
  const blockers = [];
  if (!priceValidation.valid) blockers.push(...priceValidation.errors);
  if (!merchantConfig || merchantConfig.enabled !== true) blockers.push('payment merchant is not explicitly enabled');
  if (!merchantConfig || typeof merchantConfig.provider !== 'string' || !merchantConfig.provider.trim()) blockers.push('payment provider is not configured');
  if (!humanApproval || humanApproval.approved !== true) blockers.push('Zach approval for payment activation is absent');
  if (!humanApproval || typeof humanApproval.approvalReference !== 'string' || !humanApproval.approvalReference.trim()) blockers.push('approval reference is required');
  return Object.freeze({
    status: blockers.length === 0 ? 'READY_FOR_MANUAL_INTEGRATION_REVIEW' : 'BLOCKED',
    quote,
    blockers: Object.freeze([...new Set(blockers)]),
    sideEffectsPerformed: false,
    paymentSessionCreated: false,
    chargeAttempted: false
  });
}

export function createQuoteDraft({ items, offers, priceSchedule, createdAt = new Date().toISOString() }) {
  const quote = calculateQuote(items, offers, priceSchedule);
  return Object.freeze({
    schemaVersion: 'hf.quote-draft.v1',
    createdAt,
    status: 'DRAFT_NOT_SENT',
    currency: quote.currency,
    lines: quote.lines,
    subtotalCents: quote.subtotalCents,
    amountDueCents: null,
    customerDataCollected: false,
    transmitted: false
  });
}
