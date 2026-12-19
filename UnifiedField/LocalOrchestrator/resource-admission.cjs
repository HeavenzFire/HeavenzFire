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

// Host-only metrics: Linux/macOS use normalized one-minute load average;
// Windows uses CPU-time deltas because os.loadavg() is always zero there.
// The first Windows read is UNKNOWN until a 250ms measurement window exists.
function createHostMetricsReader(dependencies = {}) {
  const platform = dependencies.platform || (() => os.platform());
  const cpuSource = dependencies.cpus || (() => os.cpus());
  const loadSource = dependencies.loadavg || (() => os.loadavg());
  const totalMemory = dependencies.totalmem || (() => os.totalmem());
  const freeMemory = dependencies.freemem || (() => os.freemem());
  const clock = dependencies.now || Date.now;
  let previousCpu = null;

  return function readHostResourceMetrics() {
    const sampledAtMs = clock();
    const cpuList = cpuSource();
    const cpuCount = cpuList.length;
    if (!Number.isInteger(cpuCount) || cpuCount < 1) return null;
    let cpuLoadRatio;

    if (platform() === 'win32') {
      let idle = 0, totalCpu = 0;
      for (const cpu of cpuList) {
        if (!cpu || !cpu.times || !finite(cpu.times.idle)) return null;
        const values = Object.values(cpu.times);
        if (values.some(value => !finite(value) || value < 0)) return null;
        idle += cpu.times.idle;
        totalCpu += values.reduce((sum, value) => sum + value, 0);
      }
      if (!previousCpu) {
        previousCpu = { sampledAtMs, idle, totalCpu };
        return null;
      }
      const elapsed = sampledAtMs - previousCpu.sampledAtMs;
      if (elapsed < 250) return null;
      const idleDelta = idle - previousCpu.idle;
      const totalDelta = totalCpu - previousCpu.totalCpu;
      previousCpu = { sampledAtMs, idle, totalCpu };
      if (elapsed > 5000 || totalDelta <= 0 || idleDelta < 0 || idleDelta > totalDelta) return null;
      cpuLoadRatio = (totalDelta - idleDelta) / totalDelta;
    } else {
      const load = loadSource()[0];
      if (!finite(load) || load < 0) return null;
      cpuLoadRatio = load / cpuCount;
    }

    const total = totalMemory();
    const free = freeMemory();
    if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(free) || free < 0 || free > total) return null;
    return {
      sampledAtMs,
      cpuLoadRatio,
      memoryUsedPercent: ((total - free) / total) * 100
    };
  };
}

const readHostResourceMetrics = createHostMetricsReader();

function createHostResourceAdmission(options = {}) {
  return createResourceAdmission({ ...options, readMetrics: options.readMetrics || readHostResourceMetrics });
}

module.exports = { DEFAULTS, createResourceAdmission, createHostResourceAdmission, createHostMetricsReader, readHostResourceMetrics, validateMetrics };
