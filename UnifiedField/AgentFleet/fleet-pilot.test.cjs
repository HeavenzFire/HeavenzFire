'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runPilot, runLocalHandler, HANDLER } = require('./fleet-pilot.cjs');

test('G6 local handler is allowlisted, deterministic, and bounded', () => {
  const payload = { handler: HANDLER, seed: 'test-seed', iterations: 12 };
  assert.equal(runLocalHandler(payload), runLocalHandler(payload));
  assert.throws(() => runLocalHandler({ ...payload, handler: 'shell.exec' }), /payload_invalid/);
  assert.throws(() => runLocalHandler({ ...payload, iterations: 100001 }), /payload_invalid/);
});

test('10 independent worker processes drain durable queue and persist evidence', async () => {
  const result = await runPilot({ workers: 10, tasks: 40, iterations: 16, timeoutMs: 60000 });
  assert.equal(result.processCount, 10);
  assert.equal(result.counts.completedTasks, 40);
  assert.equal(result.counts.failedTasks, 0);
  assert.equal(result.evidenceFiles, 40);
  assert.equal(result.integrity, true);
  assert.equal(result.registeredWorkers, 10);
  assert.equal(result.evidenceIntegrity, true);
  assert.equal(result.measurementIntegrity, true);
  assert.ok(result.peakConcurrentHandlers >= 1);
  assert.ok(result.throughputTasksPerSecond > 0);
});
