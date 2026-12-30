'use strict';

const DEFAULT_SOFT_RATIO = 0.68;
const DEFAULT_HARD_RATIO = 0.74;
const DEFAULT_MUSE_SHARE = 0.02;

function integer(value, name, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError(name + '_invalid');
  return value;
}
function normalizeBrains(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('brains_required');
  const entries = Object.entries(input).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) throw new TypeError('brains_required');
  const brains = {};
  for (const [id, raw] of entries) {
    const budgetUnits = integer(raw.budgetUnits, id + '_budgetUnits', 1);
    const remainingUnits = integer(raw.remainingUnits ?? budgetUnits, id + '_remainingUnits');
    if (remainingUnits > budgetUnits) throw new RangeError(id + '_remaining_exceeds_budget');
    brains[id] = Object.freeze({
      id, provider: String(raw.provider || id), model: String(raw.model || ''),
      budgetUnits, remainingUnits, capabilities: Object.freeze([...(raw.capabilities || ['chat'])].map(String).sort()),
      healthy: raw.healthy !== false, weight: Number.isFinite(raw.weight) && raw.weight > 0 ? raw.weight : 1
    });
  }
  return brains;
}
function createQuotaScheduler(options = {}) {
  const brains = normalizeBrains(options.brains);
  const softRatio = options.softRatio ?? DEFAULT_SOFT_RATIO;
  const hardRatio = options.hardRatio ?? DEFAULT_HARD_RATIO;
  const museMaxShare = options.museMaxShare ?? DEFAULT_MUSE_SHARE;
  if (!(softRatio > 0 && softRatio <= hardRatio && hardRatio <= 1) || !(museMaxShare >= 0 && museMaxShare < 1)) throw new RangeError('quota_policy_invalid');
  const usage = Object.fromEntries(Object.values(brains).map(b => [b.id, b.budgetUnits - b.remainingUnits]));
  const reserved = Object.fromEntries(Object.keys(brains).map(id => [id, 0]));
  const counters = { decisions: 0, routed: 0, deferred: 0, expired: 0, exhausted: 0, fallbacks: 0 };
  const queue = [];
  let sequence = 0;
  const totalBudget = Object.values(brains).reduce((n, b) => n + Math.floor(b.budgetUnits * hardRatio), 0);
  const muse = Object.keys(brains).find(id => /muse/i.test(id));
  const museCap = muse ? Math.floor(totalBudget * museMaxShare) : 0;

  function choose(request = {}, excluded = []) {
    counters.decisions++;
    const need = integer(request.estimatedUnits ?? 1, 'estimatedUnits', 1);
    const capability = String(request.capability || 'chat');
    const preferred = request.preferredBrain ? String(request.preferredBrain) : null;
    const candidates = Object.values(brains).filter(b => {
      if (excluded.includes(b.id) || !b.healthy || !b.capabilities.includes(capability)) return false;
      const hardCap = Math.floor(b.budgetUnits * hardRatio);
      if (usage[b.id] + reserved[b.id] + need > hardCap) return false;
      if (b.id === muse && usage[b.id] + reserved[b.id] + need > museCap) return false;
      if (request.soft !== false && usage[b.id] + reserved[b.id] + need > Math.floor(b.budgetUnits * softRatio)) return false;
      return true;
    });
    candidates.sort((a, b) => {
      const ar = (a.budgetUnits - usage[a.id] - reserved[a.id]) / a.budgetUnits;
      const br = (b.budgetUnits - usage[b.id] - reserved[b.id]) / b.budgetUnits;
      const ap = preferred && (a.id === preferred || a.provider === preferred) ? 1 : 0;
      const bp = preferred && (b.id === preferred || b.provider === preferred) ? 1 : 0;
      return (bp - ap) || (br - ar) || (b.weight - a.weight) || a.id.localeCompare(b.id);
    });
    const selected = candidates[0] || null;
    if (!selected) {
      const hardEligible = Object.values(brains).some(b => b.healthy && b.capabilities.includes(capability) &&
        usage[b.id] + reserved[b.id] + need <= Math.floor(b.budgetUnits * hardRatio) &&
        (b.id !== muse || usage[b.id] + reserved[b.id] + need <= museCap));
      if (hardEligible) counters.deferred++; else counters.exhausted++;
      return { brain: null, reason: hardEligible ? 'soft_limit' : 'quota_exhausted', need };
    }
    if (preferred && selected.id !== preferred && selected.provider !== preferred) counters.fallbacks++;
    reserved[selected.id] += need;
    counters.routed++;
    return { brain: selected.id, provider: selected.provider, model: selected.model, reservedUnits: need, reason: preferred && selected.id !== preferred && selected.provider !== preferred ? 'fallback' : 'preferred_or_best_remaining' };
  }
  function settle(decision, actualUnits) {
    if (!decision || !decision.brain || !Object.hasOwn(reserved, decision.brain)) throw new TypeError('reservation_required');
    const actual = integer(actualUnits, 'actualUnits', 0);
    const id = decision.brain, held = decision.reservedUnits;
    if (actual > held) {
      reserved[id] -= held;
      usage[id] += held;
      counters.reservationOverruns = (counters.reservationOverruns || 0) + 1;
      pump();
      throw new RangeError('actual_usage_exceeds_reservation');
    }
    reserved[id] -= held;
    usage[id] += actual;
    pump();
    return snapshot();
  }
  function cancel(decision) {
    if (!decision || !decision.brain || !Object.hasOwn(reserved, decision.brain)) return false;
    reserved[decision.brain] -= decision.reservedUnits;
    pump();
    return true;
  }
  function schedule(request, invoke) {
    if (typeof invoke !== 'function') return Promise.reject(new TypeError('invoke_required'));
    const deadlineAt = Number.isFinite(request.deadlineAt) ? request.deadlineAt : Date.now() + 30000;
    return new Promise((resolve, reject) => {
      const item = { ...request, invoke, resolve, reject, deadlineAt, sequence: ++sequence };
      const expireOrRearm = () => {
        const remaining = deadlineAt - Date.now();
        if (remaining > 0) {
          item.deadlineTimer = setTimeout(expireOrRearm, remaining);
          return;
        }
        pump();
      };
      item.deadlineTimer = setTimeout(expireOrRearm, Math.max(1, deadlineAt - Date.now()));
      queue.push(item);
      queue.sort((a, b) => a.deadlineAt - b.deadlineAt || a.sequence - b.sequence);
      pump();
    });
  }
  function pump() {
    const now = Date.now();
    for (let i = 0; i < queue.length;) {
      const item = queue[i];
      if (item.deadlineAt <= now) {
        queue.splice(i, 1); clearTimeout(item.deadlineTimer); counters.expired++;
        item.reject(Object.assign(new Error('quota_deferral_deadline_expired'), { code: 'QUOTA_DEADLINE_EXPIRED' }));
        continue;
      }
      const decision = choose(item);
      if (!decision.brain) { i++; continue; }
      queue.splice(i, 1); clearTimeout(item.deadlineTimer);
      Promise.resolve().then(() => item.invoke({ ...decision, brain: brains[decision.brain] }))
        .then(result => {
          const actual = result && Number.isSafeInteger(result.usageUnits) ? result.usageUnits : decision.reservedUnits;
          settle(decision, actual);
          item.resolve({ ...result, quota: { brain: decision.brain, reservedUnits: decision.reservedUnits, actualUnits: actual } });
        }, error => { cancel(decision); item.reject(error); });
    }
  }
  function snapshot() {
    return { enabled: true, schema: 'heavenzfire.quota-scheduler.v1', usage: { ...usage }, reserved: { ...reserved },
      hardLimits: Object.fromEntries(Object.values(brains).map(b => [b.id, Math.floor(b.budgetUnits * hardRatio)])),
      museCap, queueDepth: queue.length, counters: { ...counters } };
  }
  function replay(requests) {
    if (!Array.isArray(requests)) throw new TypeError('requests_must_be_array');
    const shadow = createQuotaScheduler({ brains: Object.fromEntries(Object.values(brains).map(b => [b.id, { ...b }])), softRatio, hardRatio, museMaxShare });
    return requests.map(request => {
      const d = shadow.choose(request);
      if (d.brain) shadow.settle(d, d.reservedUnits);
      return d.brain || d.reason;
    });
  }
  return Object.freeze({ choose, settle, cancel, schedule, snapshot, replay });
}
module.exports = { createQuotaScheduler, normalizeBrains, DEFAULT_SOFT_RATIO, DEFAULT_HARD_RATIO, DEFAULT_MUSE_SHARE };
