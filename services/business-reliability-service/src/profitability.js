(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HFProfitability = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DEFAULTS = Object.freeze({
    pricePerJob: 199, jobsPerWeek: 2, closeRatePct: 20, hoursPerJob: 2.5,
    hourlyCost: 25, computeApiCostPerJob: 0, platformFeePct: 0,
    fixedMonthlyCosts: 0, refundRatePct: 0
  });
  const PAYMENT_DEFAULTS = Object.freeze({
    price: 79, paidJobs: 0, actualGrossReceived: 0, refunds: 0,
    transactionOperatingCost: 0
  });
  function finiteNonNegative(v, name) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new TypeError(name + ' must be a finite non-negative number');
    return n;
  }
  function clampPct(v, name) {
    const n = finiteNonNegative(v, name);
    if (n > 100) throw new RangeError(name + ' must be between 0 and 100');
    return n;
  }
  function roundMoney(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function calculatePaymentLane(input) {
    const x = { ...PAYMENT_DEFAULTS, ...(input || {}) };
    const price = finiteNonNegative(x.price, 'price');
    const paidJobs = finiteNonNegative(x.paidJobs, 'paidJobs');
    if (!Number.isInteger(paidJobs)) throw new TypeError('paidJobs must be a whole number');
    const gross = finiteNonNegative(x.actualGrossReceived, 'actualGrossReceived');
    const refunds = finiteNonNegative(x.refunds, 'refunds');
    const transactionOperatingCost = finiteNonNegative(x.transactionOperatingCost, 'transactionOperatingCost');
    if (refunds > gross) throw new RangeError('refunds cannot exceed actualGrossReceived');
    if (paidJobs === 0 && transactionOperatingCost > 0) throw new RangeError('transactionOperatingCost requires at least one paid job');
    const estimatedOperatingCost = roundMoney(transactionOperatingCost);
    const estimatedNetPerJob = roundMoney(price - estimatedOperatingCost);
    const estimatedActualOperatingCosts = roundMoney(paidJobs * transactionOperatingCost);
    const actualNet = roundMoney(gross - estimatedActualOperatingCosts - refunds);
    return Object.freeze({
      inputs: Object.freeze(x), estimatedOperatingCost, estimatedNetPerJob,
      costFormula: 'HeavenzFire-entered operating cost per cleared transaction; no processor percentage or fixed fee assumed',
      paidJobs, actualGrossReceived: gross, estimatedActualOperatingCosts,
      refunds, actualNetReceived: actualNet,
      projectedGrossAtPaidJobs: roundMoney(price * paidJobs),
      breakEvenJobsForFixedCosts: null
    });
  }
  function calculate(input) {
    const x = { ...DEFAULTS, ...(input || {}) };
    const price = finiteNonNegative(x.pricePerJob, 'pricePerJob');
    const jobsWeek = finiteNonNegative(x.jobsPerWeek, 'jobsPerWeek');
    const close = clampPct(x.closeRatePct, 'closeRatePct') / 100;
    const hours = finiteNonNegative(x.hoursPerJob, 'hoursPerJob');
    const hourly = finiteNonNegative(x.hourlyCost, 'hourlyCost');
    const compute = finiteNonNegative(x.computeApiCostPerJob, 'computeApiCostPerJob');
    const fee = clampPct(x.platformFeePct, 'platformFeePct') / 100;
    const fixed = finiteNonNegative(x.fixedMonthlyCosts, 'fixedMonthlyCosts');
    const refund = clampPct(x.refundRatePct, 'refundRatePct') / 100;
    const jobsMonth = jobsWeek * 52 / 12 * close;
    const netReceiptsPerJob = price * (1 - fee) * (1 - refund);
    const laborPerJob = hours * hourly;
    const variableCostPerJob = laborPerJob + compute;
    const contributionPerJob = netReceiptsPerJob - variableCostPerJob;
    const monthlyRevenue = price * jobsMonth;
    const monthlyProfit = contributionPerJob * jobsMonth - fixed;
    const monthlyHours = hours * jobsMonth;
    const breakEvenJobs = contributionPerJob > 0 ? Math.ceil(fixed / contributionPerJob) : null;
    const retainedFactor = (1 - fee) * (1 - refund);
    const breakEvenPrice = retainedFactor > 0 && jobsMonth > 0 ? (variableCostPerJob + fixed / jobsMonth) / retainedFactor : null;
    return {
      inputs: x, jobsPerMonth: jobsMonth, grossRevenuePerJob: price,
      netRevenuePerJob: netReceiptsPerJob, laborCostPerJob: laborPerJob,
      computeCostPerJob: compute, totalVariableCostPerJob: variableCostPerJob,
      contributionPerJob, marginPct: netReceiptsPerJob > 0 ? contributionPerJob / netReceiptsPerJob * 100 : null,
      profitPerHour: monthlyHours > 0 ? monthlyProfit / monthlyHours : null,
      monthlyGrossRevenue: monthlyRevenue, monthlyNetReceipts: netReceiptsPerJob * jobsMonth,
      monthlyProfit, breakEvenJobsPerMonth: breakEvenJobs, breakEvenPrice
    };
  }
  return Object.freeze({ DEFAULTS, PAYMENT_DEFAULTS, calculatePaymentLane, calculate });
});
