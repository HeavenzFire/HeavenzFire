/** Integer-cent pricing only. Missing prices remain null; never coerce to $0. */
export function validatePriceSchedule(schedule, offers) {
  const errors = [];
  if (!schedule || schedule.currency !== 'USD') errors.push('currency must be USD');
  if (!schedule || schedule.approvalStatus !== 'approved') errors.push('price schedule is not approved');
  if (!schedule || typeof schedule.approvalReference !== 'string' || !schedule.approvalReference.trim()) {
    errors.push('approval reference is required');
  }
  const prices = schedule?.prices;
  for (const offer of offers) {
    const entry = prices?.[offer.id];
    if (!entry) {
      errors.push(`missing price for ${offer.id}`);
      continue;
    }
    if (!Number.isSafeInteger(entry.unitAmountCents) || entry.unitAmountCents < 0) {
      errors.push(`invalid integer-cent price for ${offer.id}`);
    }
    if (entry.approved !== true) errors.push(`price approval missing for ${offer.id}`);
  }
  return Object.freeze({ valid: errors.length === 0, errors: Object.freeze(errors) });
}

export function calculateLineItem(offer, quantity, schedule) {
  if (!offer || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new RangeError('offer and quantity (1..99) are required');
  }
  const entry = schedule?.prices?.[offer.id];
  const scheduleApproved = schedule?.currency === 'USD' && schedule?.approvalStatus === 'approved' &&
    typeof schedule?.approvalReference === 'string' && schedule.approvalReference.trim().length > 0;
  if (!scheduleApproved || !entry || !Number.isSafeInteger(entry.unitAmountCents) || entry.unitAmountCents < 0 || entry.approved !== true) {
    return Object.freeze({ offerId: offer.id, quantity, unitAmountCents: null, lineAmountCents: null, priced: false });
  }
  const lineAmountCents = entry.unitAmountCents * quantity;
  if (!Number.isSafeInteger(lineAmountCents)) throw new RangeError('line total exceeds safe integer range');
  return Object.freeze({ offerId: offer.id, quantity, unitAmountCents: entry.unitAmountCents, lineAmountCents, priced: true });
}

export function calculateQuote(items, offers, schedule) {
  if (!Array.isArray(items) || items.length === 0) throw new RangeError('at least one quote item is required');
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  const lines = items.map(({ offerId, quantity }) => {
    const offer = byId.get(offerId);
    if (!offer) throw new RangeError(`unknown offer: ${offerId}`);
    return calculateLineItem(offer, quantity, schedule);
  });
  const allPriced = lines.every((line) => line.priced);
  const subtotalCents = allPriced ? lines.reduce((sum, line) => sum + line.lineAmountCents, 0) : null;
  if (subtotalCents !== null && !Number.isSafeInteger(subtotalCents)) throw new RangeError('quote total exceeds safe integer range');
  return Object.freeze({ currency: 'USD', lines: Object.freeze(lines), allPriced, subtotalCents, status: allPriced ? 'priced-draft' : 'quote-required' });
}
