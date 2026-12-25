'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MiB,
  calculateCapacity,
  createCapacityGovernor,
  readSystemResources
} = require('./capacity-governor.cjs');

function resources(overrides = {}) {
  return {
    capturedAt: '2026-12-07T00:00:00.000Z',
    platform: 'test',
    cpuCount: 8,
    cpuLoad1m: 2,
    cpuLoadPerCore: 0.25,
    totalMemoryBytes: 8 * 1024 * MiB,
    availableMemoryBytes: 4 * 1024 * MiB,
    ...overrides
  };
}

test('capacity is bounded by request, configured ceiling, memory, and backend slots', () => {
  const plan = calculateCapacity({
    resources: resources(),
    requestedWorkers: 32,
    maxWorkers: 16,
    backendSlots: 6,
    reserveMemoryBytes: 512 * MiB,
    memoryPerWorkerBytes: 256 * MiB
  });
  assert.equal(plan.effectiveWorkers, 6);
  assert.equal(plan.grantedWorkers, 6);
  assert.deepEqual(plan.limitingFactors, ['backend']);
});

test('CPU-bound work is capped by logical CPU count while I/O work reports CPU load', () => {
  const io = calculateCapacity({
    resources: resources(),
    requestedWorkers: 16,
    maxWorkers: 16,
    backendSlots: 16,
    workloadClass: 'io'
  });
  const cpu = calculateCapacity({
    resources: resources(),
    requestedWorkers: 16,
    maxWorkers: 16,
    backendSlots: 16,
    workloadClass: 'cpu'
  });
  assert.equal(io.effectiveWorkers, 16);
  assert.equal(cpu.effectiveWorkers, 8);
  assert.equal(cpu.cpu.loadPerCore, 0.25);
  assert.equal(cpu.cpu.loadIsAdvisory, true);
});

test('memory reserve is never consumed and unknown memory fails closed', () => {
  const low = calculateCapacity({
    resources: resources({ availableMemoryBytes: 700 * MiB }),
    requestedWorkers: 8,
    maxWorkers: 8,
    backendSlots: 8,
    reserveMemoryBytes: 512 * MiB,
    memoryPerWorkerBytes: 256 * MiB
  });
  assert.equal(low.memory.slots, 0);
  assert.equal(low.effectiveWorkers, 0);
  assert.equal(low.reason, 'insufficient_memory_headroom');

  const unknown = calculateCapacity({
    resources: resources({ availableMemoryBytes: null }),
    requestedWorkers: 4,
    maxWorkers: 4,
    backendSlots: 4
  });
  assert.equal(unknown.memory.known, false);
  assert.equal(unknown.grantedWorkers, 0);
});

test('capacity governor reserves shared process-local slots and releases idempotently', () => {
  const governor = createCapacityGovernor({
    maxWorkers: 4,
    reserveMemoryBytes: 0,
    memoryPerWorkerBytes: 1,
    resourceProvider: () => resources({ availableMemoryBytes: 1024 * MiB })
  });
  const first = governor.reserve(3, { backendSlots: 4 });
  assert.equal(first.grantedWorkers, 3);
  assert.equal(governor.inspect(4, { backendSlots: 4 }).availableWorkers, 1);

  const second = governor.reserve(4, { backendSlots: 4 });
  assert.equal(second.grantedWorkers, 1);
  assert.equal(governor.inspect(4, { backendSlots: 4 }).availableWorkers, 0);

  first.release();
  first.release();
  assert.equal(governor.inspect(4, { backendSlots: 4 }).availableWorkers, 3);
  second.release();
  assert.equal(governor.inspect(4, { backendSlots: 4 }).availableWorkers, 4);
});

test('governor never grants more than current available memory or backend capacity', () => {
  let availableMemoryBytes = 1024 * MiB;
  const governor = createCapacityGovernor({
    maxWorkers: 16,
    reserveMemoryBytes: 512 * MiB,
    memoryPerWorkerBytes: 128 * MiB,
    resourceProvider: () => resources({ availableMemoryBytes })
  });
  const first = governor.reserve(8, { backendSlots: 2 });
  assert.equal(first.grantedWorkers, 2);
  first.release();

  availableMemoryBytes = 512 * MiB;
  const denied = governor.reserve(8, { backendSlots: 8 });
  assert.equal(denied.grantedWorkers, 0);
  assert.equal(denied.plan.reason, 'insufficient_memory_headroom');
});

test('invalid resource and policy values are rejected', () => {
  assert.throws(() => calculateCapacity({ resources: resources(), requestedWorkers: 0 }), /requestedWorkers/);
  assert.throws(() => calculateCapacity({ resources: resources(), requestedWorkers: 1, workloadClass: 'unknown' }), /workloadClass/);
  assert.throws(() => calculateCapacity({ resources: resources({ cpuCount: 0 }), requestedWorkers: 1 }), /resources.cpuCount/);
  assert.throws(() => createCapacityGovernor({ maxWorkers: 65 }), /maxWorkers/);
  assert.throws(() => createCapacityGovernor({
    resourceProvider: async () => resources()
  }).inspect(1), /must be synchronous/);
});

test('system resource snapshot exposes portable memory and CPU fields', () => {
  const snapshot = readSystemResources();
  assert.equal(typeof snapshot.platform, 'string');
  assert.ok(Number.isSafeInteger(snapshot.cpuCount) && snapshot.cpuCount >= 1);
  assert.ok(Number.isSafeInteger(snapshot.totalMemoryBytes));
  assert.ok(Number.isSafeInteger(snapshot.availableMemoryBytes));
  assert.ok(Number.isSafeInteger(snapshot.processRssBytes));
  assert.ok(snapshot.cpuLoad1m === null || Number.isFinite(snapshot.cpuLoad1m));
});
