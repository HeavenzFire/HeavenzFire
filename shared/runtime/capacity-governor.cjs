'use strict';

const os = require('node:os');

const MiB = 1024 * 1024;
const DEFAULT_MAX_WORKERS = 32;
const DEFAULT_RESERVE_MEMORY_BYTES = 512 * MiB;
const DEFAULT_MEMORY_PER_WORKER_BYTES = 128 * MiB;

function envInteger(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(name + ' must be an integer between ' + min + ' and ' + max);
  }
  return value;
}

function readSystemResources() {
  const cpuCount = Math.max(1, Number(
    typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length
  ) || 1);
  const load = os.loadavg();
  const cpuLoad1m = process.platform === 'win32' || !Number.isFinite(load[0]) ? null : load[0];
  return {
    capturedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    cpuCount,
    cpuLoad1m,
    cpuLoadPerCore: cpuLoad1m === null ? null : cpuLoad1m / cpuCount,
    totalMemoryBytes: Number.isFinite(os.totalmem()) ? os.totalmem() : null,
    availableMemoryBytes: Number.isFinite(os.freemem()) ? os.freemem() : null,
    processRssBytes: process.memoryUsage().rss
  };
}

function positiveInteger(value, name, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(name + ' must be an integer between 1 and ' + maximum);
  }
  return value;
}

function nonNegativeInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(name + ' must be a non-negative safe integer');
  }
  return value;
}

function calculateCapacity({
  resources,
  requestedWorkers,
  maxWorkers = DEFAULT_MAX_WORKERS,
  backendSlots = maxWorkers,
  activeWorkers = 0,
  reserveMemoryBytes = DEFAULT_RESERVE_MEMORY_BYTES,
  memoryPerWorkerBytes = DEFAULT_MEMORY_PER_WORKER_BYTES,
  workloadClass = 'io'
} = {}) {
  if (!resources || typeof resources !== 'object') throw new TypeError('resources must be an object');
  positiveInteger(requestedWorkers, 'requestedWorkers', 64);
  positiveInteger(maxWorkers, 'maxWorkers', 64);
  nonNegativeInteger(backendSlots, 'backendSlots');
  nonNegativeInteger(activeWorkers, 'activeWorkers');
  nonNegativeInteger(reserveMemoryBytes, 'reserveMemoryBytes');
  positiveInteger(memoryPerWorkerBytes, 'memoryPerWorkerBytes');
  if (!['io', 'cpu'].includes(workloadClass)) throw new TypeError('workloadClass must be io or cpu');

  const cpuCount = positiveInteger(resources.cpuCount, 'resources.cpuCount', 4096);
  const availableMemoryBytes = resources.availableMemoryBytes;
  const memoryKnown = Number.isSafeInteger(availableMemoryBytes) && availableMemoryBytes >= 0;
  const memorySlots = memoryKnown
    ? Math.max(0, Math.floor(Math.max(0, availableMemoryBytes - reserveMemoryBytes) / memoryPerWorkerBytes))
    : 0;
  const cpuSlots = workloadClass === 'cpu' ? cpuCount : maxWorkers;
  const limits = {
    requested: requestedWorkers,
    configured: maxWorkers,
    cpu: cpuSlots,
    memory: memorySlots,
    backend: backendSlots
  };
  const effectiveWorkers = Math.min(...Object.values(limits));
  const availableWorkers = Math.max(0, effectiveWorkers - activeWorkers);
  const limitingFactors = Object.entries(limits)
    .filter(([, value]) => value === effectiveWorkers)
    .map(([key]) => key);

  return {
    schema: 'heavenzfire.capacity-plan.v1',
    capturedAt: resources.capturedAt || null,
    platform: resources.platform || null,
    workloadClass,
    requestedWorkers,
    effectiveWorkers,
    activeWorkers,
    availableWorkers,
    grantedWorkers: Math.min(requestedWorkers, availableWorkers),
    limits,
    memory: {
      totalBytes: Number.isSafeInteger(resources.totalMemoryBytes) ? resources.totalMemoryBytes : null,
      availableBytes: memoryKnown ? availableMemoryBytes : null,
      reserveBytes: reserveMemoryBytes,
      estimatedBytesPerWorker: memoryPerWorkerBytes,
      slots: memorySlots,
      known: memoryKnown
    },
    cpu: {
      logicalCores: cpuCount,
      load1m: Number.isFinite(resources.cpuLoad1m) ? resources.cpuLoad1m : null,
      loadPerCore: Number.isFinite(resources.cpuLoadPerCore) ? resources.cpuLoadPerCore : null,
      slots: cpuSlots,
      loadIsAdvisory: true
    },
    backendSlots,
    limitingFactors,
    reason: availableWorkers > 0 ? 'capacity_available' : activeWorkers >= effectiveWorkers && effectiveWorkers > 0 ? 'capacity_reserved' : limitingFactors.includes('memory') ? 'insufficient_memory_headroom' : limitingFactors.includes('backend') ? 'no_backend_capacity' : 'capacity_unavailable'
  };
}

class CapacityGovernor {
  constructor(options = {}) {
    const envMax = envInteger('HF_CAPACITY_MAX_WORKERS', DEFAULT_MAX_WORKERS, 1, 64);
    const configuredMax = options.maxWorkers ?? DEFAULT_MAX_WORKERS;
    this.maxWorkers = Math.min(positiveInteger(configuredMax, 'maxWorkers', 64), envMax);
    this.reserveMemoryBytes = options.reserveMemoryBytes ??
      envInteger('HF_CAPACITY_RESERVE_MEMORY_MB', DEFAULT_RESERVE_MEMORY_BYTES / MiB, 0, 1048576) * MiB;
    this.memoryPerWorkerBytes = options.memoryPerWorkerBytes ??
      envInteger('HF_CAPACITY_MEMORY_PER_WORKER_MB', DEFAULT_MEMORY_PER_WORKER_BYTES / MiB, 1, 1048576) * MiB;
    nonNegativeInteger(this.reserveMemoryBytes, 'reserveMemoryBytes');
    positiveInteger(this.memoryPerWorkerBytes, 'memoryPerWorkerBytes');
    this.resourceProvider = options.resourceProvider || readSystemResources;
    if (typeof this.resourceProvider !== 'function') throw new TypeError('resourceProvider must be a function');
    this.activeWorkers = 0;
  }

  inspect(requestedWorkers, constraints = {}) {
    const resources = this.resourceProvider();
    if (resources && typeof resources.then === 'function') {
      throw new TypeError('resourceProvider must be synchronous');
    }
    return calculateCapacity({
      resources,
      requestedWorkers,
      maxWorkers: this.maxWorkers,
      backendSlots: constraints.backendSlots ?? this.maxWorkers,
      activeWorkers: this.activeWorkers,
      reserveMemoryBytes: constraints.reserveMemoryBytes ?? this.reserveMemoryBytes,
      memoryPerWorkerBytes: constraints.memoryPerWorkerBytes ?? this.memoryPerWorkerBytes,
      workloadClass: constraints.workloadClass || 'io'
    });
  }

  reserve(requestedWorkers, constraints = {}) {
    const plan = this.inspect(requestedWorkers, constraints);
    const grantedWorkers = plan.grantedWorkers;
    this.activeWorkers += grantedWorkers;
    let released = false;
    return Object.freeze({
      plan: { ...plan, grantedWorkers, activeWorkers: this.activeWorkers },
      grantedWorkers,
      release: () => {
        if (released) return;
        released = true;
        this.activeWorkers = Math.max(0, this.activeWorkers - grantedWorkers);
      }
    });
  }
}

function createCapacityGovernor(options) {
  return new CapacityGovernor(options);
}

module.exports = {
  MiB,
  DEFAULT_MAX_WORKERS,
  DEFAULT_RESERVE_MEMORY_BYTES,
  DEFAULT_MEMORY_PER_WORKER_BYTES,
  readSystemResources,
  calculateCapacity,
  CapacityGovernor,
  createCapacityGovernor
};
