'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { collectSnapshot, occupancy, validateSnapshot } = require('./gtie-telemetry.cjs');

test('occupancy is bounded and rejects invalid denominators', () => {
  assert.equal(occupancy(1, 4), 0.25);
  assert.equal(occupancy(8, 4), 1);
  assert.equal(occupancy(1, 0), null);
  assert.equal(occupancy(-1, 4), null);
});
test('collector records real-shaped health data and explicitly marks missing lane telemetry', async () => {
  const fakeFetch = async url => ({
    ok: true, status: 200,
    json: async () => url.includes('18797')
      ? { ok: true, activeRuns: 1, maxParallel: 2, agentRoles: 16, dispatchTelemetry: { schemaVersion: 1, mode: 'single-slot-reject-when-busy', activeRuns: 1, waitingRuns: 0, waitingRunsAvailable: true, acceptedRuns: 3, completedRuns: 2, failedRuns: 0, rejectedBusyRuns: 1, activeRoles: 1, pendingUndispatchedRoles: 15, roleStates: { architect: { status: 'running', dispatchedAt: '2026-12-03T12:00:00.000Z', terminalAt: null, durationMs: null } } } }
      : { ok: true, inference: { active: 1, limit: 1 }, topologyNodes: 16, audit: { valid: true } }
  });
  const snapshot = await collectSnapshot({ fetchImpl: fakeFetch, now: Date.parse('2026-12-03T12:00:00.000Z') });
  assert.equal(snapshot.aggregate.orchestratorConcurrencyUtilization, 0.5);
  assert.equal(snapshot.aggregate.orchestratorRoleDispatchAvailable, true);
  assert.equal(snapshot.aggregate.orchestratorActiveRoles, 1);
  assert.equal(snapshot.aggregate.orchestratorPendingUndispatchedRoles, 15);
  assert.equal(snapshot.orchestratorDispatch.rejectedBusyRuns, 1);
  assert.equal(snapshot.orchestratorDispatch.roleStates.architect.status, 'running');
  assert.equal(snapshot.aggregate.gtieInferenceUtilization, 1);
  assert.equal(snapshot.routingSafety.laneSpecificLoadAvailable, false);
  assert.equal(snapshot.routingSafety.queueDepthAvailable, false);
});
test('failed probes are represented as unavailable, not zero load', async () => {
  const snapshot = await collectSnapshot({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(snapshot.services.orchestrator.ok, false);
  assert.equal(snapshot.aggregate.orchestratorConcurrencyUtilization, null);
});
test('snapshot freshness gate rejects stale records', () => {
  const snapshot = { schemaVersion: 1, observedAt: '2026-12-03T12:00:00.000Z', services: { orchestrator: {}, gtie: {} } };
  assert.equal(validateSnapshot(snapshot, 5000, Date.parse('2026-12-03T12:00:02.000Z')).valid, true);
  assert.equal(validateSnapshot(snapshot, 5000, Date.parse('2026-12-03T12:00:10.000Z')).reason, 'stale_snapshot');
});
