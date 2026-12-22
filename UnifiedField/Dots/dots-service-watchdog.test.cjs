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

test('treats missing or non-boolean probe health as unknown, never healthy', async () => {
  for (const sample of [{}, { ok: 'yes' }, { healthy: true }]) {
    const watchdog = createDotsServiceWatchdog({
      services: [{ id: 'ambiguous-service', criticality: 'critical', probe: async () => sample }]
    });
    const report = await watchdog.pollOnce();
    assert.equal(report.decision, 0);
    assert.equal(report.unknownCount, 1);
    assert.equal(report.healthyCount, 0);
    assert.equal(report.services[0].reason, 'probe_result_invalid');
    assert.equal(report.systemicRisk, 'elevated');
  }
});

test('detects capacity saturation and degrades admission without automatic remediation', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [{ id: 'worker-pool', probe: async () => ({ ok: true, active: 9, capacity: 10, queueDepth: 12 }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, 0);
  assert.equal(report.services[0].status, 'degraded');
  assert.equal(report.bottlenecks[0].kind, 'capacity_saturated');
  assert.equal(report.automaticRemediation, false);
});

test('detects queue-depth pressure even when worker capacity is not saturated', async () => {
  const watchdog = createDotsServiceWatchdog({
    thresholds: { queueWarningDepth: 10 },
    services: [{ id: 'worker-pool', probe: async () => ({ ok: true, active: 1, capacity: 10, queueDepth: 12 }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.services[0].status, 'degraded');
  assert.ok(report.services[0].reasons.includes('queue_depth_high'));
  assert.equal(report.bottlenecks[0].kind, 'queue_depth_high');
});

test('bounds probe duration and reports timeout as unknown without leaking exception details', async () => {
  const watchdog = createDotsServiceWatchdog({
    probeTimeoutMs: 10,
    services: [{ id: 'stalled-service', criticality: 'critical', probe: () => new Promise(() => {}) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.unknownCount, 1);
  assert.equal(report.services[0].reason, 'probe_timeout');
  assert.equal(report.systemicRisk, 'elevated');
  assert.equal(report.automaticRemediation, false);
});

test('signals cooperative probe cancellation when the timeout expires', async () => {
  let aborted = false;
  const watchdog = createDotsServiceWatchdog({
    probeTimeoutMs: 10,
    services: [{
      id: 'cooperative-service',
      probe: ({ signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = signal.aborted;
          reject(new Error('probe_cancelled'));
        }, { once: true });
      })
    }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.services[0].reason, 'probe_timeout');
  assert.equal(aborted, true);
});

test('does not copy arbitrary probe metadata into health reports', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [{ id: 'ledger', probe: async () => ({ ok: true, metadata: { secretLikeValue: 'must-not-appear' } }) }]
  });
  const report = await watchdog.pollOnce();
  assert.equal(JSON.stringify(report).includes('must-not-appear'), false);
  assert.equal(Object.hasOwn(report.services[0], 'metadata'), false);
});

test('propagates unknown dependency state without inventing downstream failure', async () => {
  const watchdog = createDotsServiceWatchdog({
    services: [
      { id: 'database', criticality: 'critical', probe: async () => { throw new Error('private exception detail'); } },
      { id: 'api-service', dependsOn: ['database'], probe: async () => ({ ok: true }) }
    ]
  });
  const report = await watchdog.pollOnce();
  assert.equal(report.decision, 0);
  assert.equal(report.downCount, 0);
  assert.equal(report.unknownCount, 2);
  assert.deepEqual(report.services[1].blockedBy, ['database']);
  assert.equal(report.systemicRisk, 'elevated');
  assert.equal(JSON.stringify(report).includes('private exception detail'), false);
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

test('rejects invalid threshold configuration', () => {
  assert.throws(() => createDotsServiceWatchdog({
    thresholds: { queueWarningRatio: 1.5 },
    services: []
  }), /threshold_invalid/);
});
