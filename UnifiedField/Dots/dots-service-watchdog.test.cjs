'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDotsServiceWatchdog } = require('./dots-service-watchdog.cjs');

test('reports healthy services with ternary allow', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [{ id: 'ledger', criticality: 'critical', probe: async () => ({ ok: true, latencyMs: 10 }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, 1);
  assert.equal(report.systemicRisk, 'nominal');
  assert.equal(report.healthyCount, 1);
});

test('detects saturation and degrades admission without automatic remediation', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [{ id: 'worker-pool', probe: async () => ({ ok: true, active: 9, capacity: 10, queueDepth: 12 }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, 0);
  assert.equal(report.services[0].status, 'degraded');
  assert.equal(report.bottlenecks[0].kind, 'capacity_saturated');
  assert.equal(report.automaticRemediation, false);
});

test('propagates unknown dependency state without inventing downstream failure', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [
      { id: 'database', criticality: 'critical', probe: async () => { throw new Error('offline'); } },
      { id: 'api-service', dependsOn: ['database'], probe: async () => ({ ok: true }) }
    ]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, 0);
  assert.equal(report.downCount, 0);
  assert.equal(report.unknownCount, 2);
  assert.deepEqual(report.services[1].blockedBy, ['database']);
  assert.equal(report.systemicRisk, 'elevated');
});

test('rejects missing dependencies and dependency cycles', () => {
  assert.throws(() => createDotsServiceWatchdog({
    services: [{ id: 'api-service', dependsOn: ['missing'], probe: async () => ({ ok: true }) }]
  }), /service_dependency_missing/);
  assert.throws(() => createDotsServiceWatchdog({
    services: [
      { id: 'service-a', dependsOn: ['service-b'], probe: async () => ({ ok: true }) },
      { id: 'service-b', dependsOn: ['service-a'], probe: async () => ({ ok: true }) }
    ]
  }), /service_dependency_cycle/);
});

test('turns observed incidents into approval-pending maintenance proposals only', async () => {
  const proposals = [];
  const core = { createTask: task => { proposals.push(task); return { status: 'awaiting_approval' }; } };
  const watchdog = createDotsServiceWatchdog({
    core,
    services: [{ id: 'peerlink', criticality: 'critical', probe: async () => ({ ok: false }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, -1);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].type, 'maintenance');
  assert.equal(proposals[0].input.remediationMode, 'proposal_only');
});

test('rejects duplicate and malformed service identifiers', () => {
  assert.throws(() => createDotsServiceWatchdog({
    services: [
      { id: 'duplicate', probe: async () => ({ ok: true }) },
      { id: 'duplicate', probe: async () => ({ ok: true }) }
    ]
  }), /service_definition_invalid/);
});
