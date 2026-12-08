'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const {
  evaluatePerformance, appendHashChainedRecord, readLastHash, cpuUsage
} = require('./performance-controller.cjs');

function sample(overrides = {}) {
  return {
    memory: { freeBytes: 2 * 1024 ** 3, totalBytes: 8 * 1024 ** 3 },
    cpu: { percent: 25 },
    orchestrator: { activeRuns: 0, maxParallel: 1, roles: 16, modelAssignments: 16, authConfigured: true, approvalVerifierConfigured: true },
    tasks: { approvedOlderThan30s: 0 },
    ...overrides
  };
}

test('low memory holds concurrency at one', () => {
  const result = evaluatePerformance(sample({ memory: { freeBytes: 800 * 1024 ** 2 } }));
  assert.ok(result.actions.includes('hold_concurrency_at_one'));
  assert.equal(result.autoTuningApplied, false);
});

test('critical memory pressure pauses new admissions', () => {
  const result = evaluatePerformance(sample({ memory: { freeBytes: 400 * 1024 ** 2 } }));
  assert.ok(result.actions.includes('pause_new_admissions_until_memory_recovers'));
});

test('active run lock is respected', () => {
  const result = evaluatePerformance(sample({ orchestrator: { activeRuns: 1, maxParallel: 2 } }));
  assert.ok(result.actions.includes('respect_active_run_lock'));
});

test('stale approved task is surfaced when no run is active', () => {
  const result = evaluatePerformance(sample({ tasks: { approvedOlderThan30s: 1 } }));
  assert.ok(result.actions.includes('investigate_stale_approved_tasks'));
});

test('high CPU defers nonessential refinement', () => {
  const result = evaluatePerformance(sample({ cpu: { percent: 95 } }));
  assert.ok(result.actions.includes('defer_nonessential_refinement'));
});

test('hash-chained records link to prior record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-perf-'));
  const file = path.join(dir, 'ledger.jsonl');
  try {
    const first = appendHashChainedRecord(file, { n: 1 }, 'GENESIS');
    const second = appendHashChainedRecord(file, { n: 2 }, first);
    assert.equal(readLastHash(file), second);
    const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(rows[1].previousHash, rows[0].hash);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CPU utilization handles invalid baseline', () => {
  assert.equal(cpuUsage(10, 10), null);
});

test('CPU utilization is calculated from interval deltas', () => {
  assert.equal(cpuUsage({ total: 100, idle: 50 }, { total: 200, idle: 125 }), 25);
});


test('performance controller holds admissions when trust controls or model routing are incomplete', () => {
  const result = evaluatePerformance(sample({
    orchestrator: {
      activeRuns: 0,
      maxParallel: 1,
      roles: 16,
      modelAssignments: 15,
      authConfigured: true,
      approvalVerifierConfigured: false
    }
  }));
  assert.ok(result.actions.includes('hold_admissions_approval_verifier_missing'));
  assert.ok(result.actions.includes('hold_admissions_incomplete_role_model_routing'));
  assert.equal(result.autoTuningApplied, false);
});


test('performance observer refuses remote destinations before attaching bearer credentials', async () => {
  const { collectObservation } = require('./performance-controller.cjs');
  await assert.rejects(collectObservation({
    healthUrl: 'https://example.com/health',
    tasksUrl: 'https://example.com/api/tasks'
  }), /requires_http_loopback/);
});
