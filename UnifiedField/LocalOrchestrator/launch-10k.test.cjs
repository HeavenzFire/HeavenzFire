'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('LocalOrchestrator launch-10k entrypoint runs a bounded forked worker smoke batch', { timeout: 60000 }, () => {
  const entrypoint = path.join(__dirname, 'launch-10k.cjs');
  const run = spawnSync(process.execPath, [entrypoint], {
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      HF_ORCHESTRATOR_SCALE_WORKERS: '8',
      HF_ORCHESTRATOR_SCALE_DOTS: '250',
      HF_ORCHESTRATOR_SCALE_KILLS: '2'
    }
  });
  assert.equal(run.error, undefined, run.error && run.error.message);
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(report.entrypoint, 'UnifiedField/LocalOrchestrator/launch-10k.cjs');
  assert.equal(report.requestedWorkers, 8);
  assert.equal(report.dotCount, 250);
  assert.equal(report.completed, 250);
  assert.equal(report.uniqueReceipts, 250);
  assert.equal(report.verifiedReceipts, 250);
  assert.equal(report.peakLiveWorkers, 8);
  assert.equal(report.peakActiveWorkers, 8);
  assert.equal(report.killCount, 2);
  assert.equal(report.recoveries, 2);
  assert.ok(report.heartbeatCount > 0);
  assert.equal(report.leaseTimeoutKills, 0);
  assert.equal(report.staleResultMessages, 0);
  assert.equal(report.errors, 0);
  assert.ok(report.distinctPids >= 10);
  assert.ok(report.peakWorkerRssBytes > 0);
  assert.ok(report.peakTotalRssBytes >= report.peakWorkerRssBytes);
  assert.equal(report.pids.length, report.distinctPids);
  assert.ok(report.latencyMs.p50 > 0);
  assert.ok(report.latencyMs.p95 >= report.latencyMs.p50);
});
