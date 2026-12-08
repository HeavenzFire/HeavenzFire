'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DispatchAdapter } = require('./gtie-dispatch-adapter.cjs');

test('pairs real-shaped start and completion events without inventing lane identity', () => {
  const adapter = new DispatchAdapter();
  assert.equal(adapter.ingest({ runId: 'run-a', roleId: 'architect', type: 'role_started', at: '2026-12-04T10:00:00.000Z', model: 'local-qwen' }).pending, true);
  const result = adapter.ingest({ runId: 'run-a', roleId: 'architect', type: 'role_completed', at: '2026-12-04T10:00:02.250Z', durationMs: 2100 });
  assert.equal(result.accepted, true);
  assert.equal(result.record.elapsedMs, 2250);
  assert.equal(result.record.modelReportedDurationMs, 2100);
  assert.equal(result.record.workerId, null);
  assert.equal(result.record.laneId, null);
  assert.equal(adapter.snapshot().pendingStarts, 0);
});

test('records blocked roles without fabricating a start time', () => {
  const adapter = new DispatchAdapter();
  const result = adapter.ingest({ runId: 'run-b', roleId: 'builder', type: 'role_blocked', at: '2026-12-04T10:01:00.000Z' });
  assert.equal(result.record.status, 'blocked');
  assert.equal(result.record.startedAt, null);
  assert.equal(result.record.elapsedMs, null);
});

test('rejects duplicate starts and terminal events earlier than start', () => {
  const adapter = new DispatchAdapter();
  const start = { runId: 'run-c', roleId: 'planner', type: 'role_started', at: '2026-12-04T10:02:00.000Z' };
  assert.equal(adapter.ingest(start).accepted, true);
  assert.equal(adapter.ingest(start).reason, 'duplicate_role_start');
  assert.equal(adapter.ingest({ runId: 'run-c', roleId: 'planner', type: 'role_failed', at: '2026-12-03T10:02:00.000Z' }).reason, 'terminal_before_start');
  assert.equal(adapter.snapshot().pendingStarts, 1);
  assert.equal(adapter.snapshot().rejectedEvents, 2);
});

test('ignores run and repair progress events before role identity validation', () => {
  const adapter = new DispatchAdapter();
  assert.equal(adapter.ingest({ runId: 'r', type: 'run_started', at: '2026-12-04T10:00:00.000Z' }).ignored, true);
  assert.equal(adapter.ingest({ runId: 'r', roleId: 'x', type: 'role_repair_started', at: '2026-12-04T10:00:00.000Z' }).ignored, true);
  assert.equal(adapter.ingest({ runId: 'r', type: 'run_finished', at: '2026-12-04T10:01:00.000Z' }).ignored, true);
  assert.equal(adapter.snapshot().rejectedEvents, 0);
});

test('rejects malformed identity for tracked role events', () => {
  const adapter = new DispatchAdapter();
  assert.equal(adapter.ingest({ runId: '', roleId: 'x', type: 'role_started', at: '2026-12-04T10:00:00.000Z' }).reason, 'missing_or_invalid_identity_or_timestamp');
});
