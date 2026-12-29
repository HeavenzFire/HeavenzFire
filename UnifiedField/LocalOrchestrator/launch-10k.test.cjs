'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('LocalOrchestrator launch-10k entrypoint runs 256 forked workers and exactly-once 10k Dot batch', { timeout: 180000 }, () => {
  const entrypoint = path.join(__dirname, 'launch-10k.cjs');
  const run = spawnSync(process.execPath, [entrypoint], {
    encoding: 'utf8',
    timeout: 150000,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      HF_ORCHESTRATOR_SCALE_WORKERS: '256',
      HF_ORCHESTRATOR_SCALE_DOTS: '10000',
      HF_ORCHESTRATOR_SCALE_KILLS: '64'
    }
  });
  assert.equal(run.error, undefined, run.error && run.error.message);
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(report.entrypoint, 'UnifiedField/LocalOrchestrator/launch-10k.cjs');
  assert.equal(report.requestedWorkers, 256);
  assert.equal(report.dotCount, 10000);
  assert.equal(report.completed, 10000);
  assert.equal(report.uniqueReceipts, 10000);
  assert.equal(report.verifiedReceipts, 10000);
  assert.equal(report.peakLiveWorkers, 256);
  assert.equal(report.peakActiveWorkers, 256);
  assert.equal(report.killCount, 64);
  assert.equal(report.recoveries, 64);
  assert.ok(report.heartbeatCount > 0);
  assert.equal(report.leaseTimeoutKills, 0);
  assert.equal(report.staleResultMessages, 0);
  assert.equal(report.errors, 0);
  assert.ok(report.distinctPids >= 320);
  assert.ok(report.latencyMs.p50 > 0);
  assert.ok(report.latencyMs.p95 >= report.latencyMs.p50);
});
