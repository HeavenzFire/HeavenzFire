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
  return Object.freeze({ DEFAULTS, calculate });
});
