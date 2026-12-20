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
    price: 79, feePct: 2.99, fixedFee: 0.49, paidJobs: 0,
    actualGrossReceived: 0, refunds: 0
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
  function paymentFee(gross, feePct, fixedFee) {
    const g = finiteNonNegative(gross, 'gross');
    const p = clampPct(feePct, 'feePct') / 100;
    const f = finiteNonNegative(fixedFee, 'fixedFee');
    return Math.round((g * p + f + Number.EPSILON) * 100) / 100;
  }
  function calculatePaymentLane(input) {
    const x = { ...PAYMENT_DEFAULTS, ...(input || {}) };
    const price = finiteNonNegative(x.price, 'price');
    const feePct = clampPct(x.feePct, 'feePct');
    const fixedFee = finiteNonNegative(x.fixedFee, 'fixedFee');
    const paidJobs = finiteNonNegative(x.paidJobs, 'paidJobs');
    const gross = finiteNonNegative(x.actualGrossReceived, 'actualGrossReceived');
    const refunds = finiteNonNegative(x.refunds, 'refunds');
    if (refunds > gross) throw new RangeError('refunds cannot exceed actualGrossReceived');
    const estimatedFee = paymentFee(price, feePct, fixedFee);
    const estimatedNetPerJob = Math.round((price - estimatedFee + Number.EPSILON) * 100) / 100;
    const actualFeeEstimate = paidJobs * paymentFee(gross / (paidJobs || 1), feePct, fixedFee);
    const actualNet = Math.round((gross - actualFeeEstimate - refunds + Number.EPSILON) * 100) / 100;
    return Object.freeze({
      inputs: Object.freeze(x), estimatedFee, estimatedNetPerJob,
      feeFormula: '(' + price.toFixed(2) + ' × ' + feePct + '%) + ' + fixedFee.toFixed(2),
      paidJobs, actualGrossReceived: gross, estimatedActualFees: Math.round(actualFeeEstimate * 100) / 100,
      refunds, actualNetReceived: actualNet,
      projectedGrossAtPaidJobs: Math.round(price * paidJobs * 100) / 100,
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
    const grossPerJob = price;
    const netReceiptsPerJob = price * (1 - fee) * (1 - refund);
    const laborPerJob = hours * hourly;
    const variableCostPerJob = laborPerJob + compute;
    const contributionPerJob = netReceiptsPerJob - variableCostPerJob;
    const monthlyRevenue = grossPerJob * jobsMonth;
    const monthlyProfit = contributionPerJob * jobsMonth - fixed;
    const monthlyHours = hours * jobsMonth;
    const breakEvenJobs = contributionPerJob > 0 ? Math.ceil(fixed / contributionPerJob) : null;
    const retainedFactor = (1 - fee) * (1 - refund);
    const breakEvenPrice = retainedFactor > 0 && jobsMonth > 0 ? (variableCostPerJob + fixed / jobsMonth) / retainedFactor : null;
    return {
      inputs: x, jobsPerMonth: jobsMonth, grossRevenuePerJob: grossPerJob,
      netRevenuePerJob: netReceiptsPerJob, laborCostPerJob: laborPerJob,
      computeCostPerJob: compute, totalVariableCostPerJob: variableCostPerJob,
      contributionPerJob, marginPct: netReceiptsPerJob > 0 ? contributionPerJob / netReceiptsPerJob * 100 : null,
      profitPerHour: monthlyHours > 0 ? monthlyProfit / monthlyHours : null,
      monthlyGrossRevenue: monthlyRevenue, monthlyNetReceipts: netReceiptsPerJob * jobsMonth,
      monthlyProfit, breakEvenJobsPerMonth: breakEvenJobs, breakEvenPrice
    };
  }
  return Object.freeze({ DEFAULTS, PAYMENT_DEFAULTS, paymentFee, calculatePaymentLane, calculate });
});
