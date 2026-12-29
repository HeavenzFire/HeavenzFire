'use strict';
const DEFAULT_BRAINS = Object.freeze({ GPT: 0.45, Gemini: 0.45, Muse: 0.10 });
class QuotaGuard {
  constructor(options = {}) {
    this.windowEndsUtc = options.windowEndsUtc || '2027-01-03T23:59:59.999Z';
    this.budgetUnits = options.budgetUnits ?? 100;
    this.warningRatio = options.warningRatio ?? 0.85;
    this.allocations = options.allocations || DEFAULT_BRAINS;
    this.used = Object.fromEntries(Object.keys(this.allocations).map(k => [k, 0]));
    this.totalInferences = 0;
    const initial = options.initialUsedUnits ?? Math.floor(this.budgetUnits * 0.26);
    if (!Number.isSafeInteger(initial) || initial < 0 || initial > this.budgetUnits) throw new TypeError('INITIAL_QUOTA_INVALID');
    let remaining = initial;
    for (const brain of Object.keys(this.allocations)) {
      const assigned = Math.min(remaining, Math.floor(initial * this.allocations[brain]));
      this.used[brain] += assigned; remaining -= assigned;
    }
    if (remaining) this.used[Object.keys(this.allocations)[0]] += remaining;
    this.totalInferences = initial;
  }
  route(task = {}) {
    if (task.bulk === true || task.priority === 'bulk') return 'GPT';
    if (task.research === true || task.parallel === true) return 'Gemini';
    return 'GPT';
  }
  record(brain, units = 1, now = Date.now()) {
    if (!Object.prototype.hasOwnProperty.call(this.used, brain)) throw new Error('UNKNOWN_BRAIN');
    if (!Number.isSafeInteger(units) || units < 1) throw new TypeError('INFERENCE_UNITS_INVALID');
    if (Date.parse(this.windowEndsUtc) < now) return { allowed: false, reason: 'BUDGET_WINDOW_EXPIRED', used: this.totalInferences };
    const limit = Math.floor(this.budgetUnits * (this.allocations[brain] || 0));
    if (this.totalInferences + units > this.budgetUnits || this.used[brain] + units > limit) return { allowed: false, reason: 'BUDGET_EXCEEDED', used: this.totalInferences, brainUsed: this.used[brain], brainLimit: limit };
    this.used[brain] += units; this.totalInferences += units;
    const ratio = this.totalInferences / this.budgetUnits;
    return { allowed: true, warning: ratio >= this.warningRatio, used: this.totalInferences, remaining: this.budgetUnits - this.totalInferences, ratio };
  }
  snapshot() { return { windowEndsUtc: this.windowEndsUtc, budgetUnits: this.budgetUnits, totalInferences: this.totalInferences, used: { ...this.used }, remaining: this.budgetUnits - this.totalInferences }; }
}
module.exports = { QuotaGuard, DEFAULT_BRAINS };
