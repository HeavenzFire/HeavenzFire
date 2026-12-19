'use strict';

const os = require('node:os');

const DEFAULTS = Object.freeze({
  maxActiveTasks: 10,
  maxQueuedTasks: 1000,
  maxMetricsAgeMs: 5000,
  maxCpuLoadRatio: 0.85,
  maxMemoryUsedPercent: 85,
  futureClockSkewMs: 1000
});

function finite(value) { return typeof value === 'number' && Number.isFinite(value); }

function normalizePolicy(options = {}) {
  const policy = { ...DEFAULTS, ...options };
  for (const key of ['maxActiveTasks', 'maxQueuedTasks', 'maxMetricsAgeMs', 'futureClockSkewMs']) {
    if (!Number.isSafeInteger(policy[key]) || policy[key] < 1) throw new RangeError('admission_' + key + '_invalid');
  }
  if (!finite(policy.maxCpuLoadRatio) || policy.maxCpuLoadRatio <= 0 || policy.maxCpuLoadRatio > 4) {
    throw new RangeError('admission_maxCpuLoadRatio_invalid');
  }
  if (!finite(policy.maxMemoryUsedPercent) || policy.maxMemoryUsedPercent <= 0 || policy.maxMemoryUsedPercent >= 100) {
    throw new RangeError('admission_maxMemoryUsedPercent_invalid');
  }
  if (typeof policy.readMetrics !== 'function') throw new TypeError('admission_metrics_provider_required');
  return Object.freeze(policy);
}

function validateMetrics(metrics, now, policy) {
  if (!metrics || typeof metrics !== 'object' ||
      !Number.isSafeInteger(metrics.sampledAtMs) ||
      !finite(metrics.cpuLoadRatio) || metrics.cpuLoadRatio < 0 ||
      !finite(metrics.memoryUsedPercent) || metrics.memoryUsedPercent < 0 || metrics.memoryUsedPercent > 100) {
    return { ok: false, reason: 'resource_metrics_unknown' };
  }
  const age = now - metrics.sampledAtMs;
  if (age < -policy.futureClockSkewMs) return { ok: false, reason: 'resource_metrics_from_future' };
  if (age > policy.maxMetricsAgeMs) return { ok: false, reason: 'resource_metrics_stale' };
  if (metrics.cpuLoadRatio >= policy.maxCpuLoadRatio) return { ok: false, reason: 'cpu_load_limit_reached' };
  if (metrics.memoryUsedPercent >= policy.maxMemoryUsedPercent) return { ok: false, reason: 'memory_limit_reached' };
  return { ok: true, reason: 'resources_within_budget', metricsAgeMs: Math.max(0, age) };
}

function createResourceAdmission(options = {}) {
  const policy = normalizePolicy(options);

  function readValidatedMetrics(now = Date.now()) {
    let metrics;
    try { metrics = policy.readMetrics(); }
    catch { return { ok: false, reason: 'resource_metrics_unavailable' }; }
    return validateMetrics(metrics, now, policy);
  }

  function evaluateClaim({ activeTasks, queuedTasks, now = Date.now() } = {}) {
    if (!Number.isSafeInteger(activeTasks) || activeTasks < 0 ||
        !Number.isSafeInteger(queuedTasks) || queuedTasks < 0 ||
        !Number.isSafeInteger(now)) return { allowed: false, reason: 'admission_state_invalid' };
    if (queuedTasks < 1) return { allowed: false, reason: 'queue_empty' };
    if (activeTasks >= policy.maxActiveTasks) return { allowed: false, reason: 'active_task_limit_reached' };
    const resources = readValidatedMetrics(now);
    if (!resources.ok) return { allowed: false, reason: resources.reason };
    return { allowed: true, reason: 'admitted', metricsAgeMs: resources.metricsAgeMs };
  }

  function evaluateEnqueue({ queuedTasks } = {}) {
    if (!Number.isSafeInteger(queuedTasks) || queuedTasks < 0) return { allowed: false, reason: 'admission_state_invalid' };
    if (queuedTasks >= policy.maxQueuedTasks) return { allowed: false, reason: 'queue_capacity_reached' };
    return { allowed: true, reason: 'queue_capacity_available' };
  }

  return Object.freeze({
    policy: Object.freeze({
      maxActiveTasks: policy.maxActiveTasks,
      maxQueuedTasks: policy.maxQueuedTasks,
      maxMetricsAgeMs: policy.maxMetricsAgeMs,
      maxCpuLoadRatio: policy.maxCpuLoadRatio,
      maxMemoryUsedPercent: policy.maxMemoryUsedPercent
    }),
    evaluateClaim,
    evaluateEnqueue
  });
}

// Linux/macOS load average is normalized by logical CPU count. Windows does
// not expose a meaningful load average through os.loadavg(); return UNKNOWN
// there rather than translating its documented zero values into spare capacity.
function readHostResourceMetrics() {
  const load = os.loadavg()[0];
  const cpuCount = os.cpus().length;
  if (os.platform() === 'win32' || !finite(load) || !Number.isInteger(cpuCount) || cpuCount < 1) return null;
  const total = os.totalmem();
  const free = os.freemem();
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(free) || free < 0 || free > total) return null;
  return {
    sampledAtMs: Date.now(),
    cpuLoadRatio: load / cpuCount,
    memoryUsedPercent: ((total - free) / total) * 100
  };
}

function createHostResourceAdmission(options = {}) {
  return createResourceAdmission({ ...options, readMetrics: options.readMetrics || readHostResourceMetrics });
}

module.exports = { DEFAULTS, createResourceAdmission, createHostResourceAdmission, readHostResourceMetrics, validateMetrics };
