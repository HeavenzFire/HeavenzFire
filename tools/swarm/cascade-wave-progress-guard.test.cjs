'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createWaveProgressGuard, EXIT, TOTAL_DOTS, DOTS_PER_WAVE, identity, canonical } = require('./cascade-wave-progress-guard.cjs');

function recordsForWave(wave, status = 'completed') {
  const start = (wave - 1) * DOTS_PER_WAVE + 1;
  return Array.from({ length: DOTS_PER_WAVE }, (_, i) => {
    const id = identity(start + i);
    return { jobId: id.jobId, dotId: id.dotId, wave: id.wave, shard: id.shard, status };
  });
}

test('builds exact deterministic 10-wave, 100-shard, 10k-Dot plan with honest empty progress', () => {
  const a = createWaveProgressGuard();
  const b = createWaveProgressGuard();
  assert.deepEqual(a, b);
  assert.equal(a.verdict, 'PLAN');
  assert.equal(a.exitCode, EXIT.PLAN);
  assert.equal(a.cohort.totalDots, TOTAL_DOTS);
  assert.equal(a.waves.length, 10);
  assert.equal(a.cohort.totalShards, 100);
  assert.equal(a.jobs.length, 10000);
  assert.equal(a.jobs[0].jobId, 'cascade-job-00001');
  assert.equal(a.jobs.at(-1).dotId, 'dot-10000');
  assert.equal(a.waves.every(w => w.shards.length === 10), true);
  assert.equal(a.waves.every(w => w.shards.every(s => s.counts.planned === 100)), true);
  assert.equal(a.accounting.plannedJobs, 10000);
  assert.equal(a.accounting.queuedJobs + a.accounting.runningJobs + a.accounting.completedJobs, 0);
  assert.equal(a.accounting.dispatchedJobs, 0);
  assert.equal(a.dispatchPerformed, false);
});

test('10k observed path counts queued, running, and completed only from supplied records', () => {
  const jobs = [
    ...recordsForWave(1, 'completed'),
    ...recordsForWave(2, 'queued').slice(0, 20),
    ...recordsForWave(2, 'running').slice(20, 35)
  ];
  const result = createWaveProgressGuard({ observedProgress: { jobs } });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.equal(result.accounting.observedJobs, 1035);
  assert.equal(result.accounting.completedJobs, 1000);
  assert.equal(result.accounting.queuedJobs, 20);
  assert.equal(result.accounting.runningJobs, 15);
  assert.equal(result.accounting.plannedJobs, 8965);
  assert.equal(result.waves[0].status, 'completed');
  assert.equal(result.waves[1].status, 'running');
  assert.equal(result.accounting.dispatchedJobs, 0);
});

test('completed 10k path reports completion only when every explicit record is completed', () => {
  const result = createWaveProgressGuard({ observedProgress: { jobs: Array.from({ length: TOTAL_DOTS }, (_, i) => {
    const id = identity(i + 1);
    return { jobId: id.jobId, dotId: id.dotId, wave: id.wave, shard: id.shard, status: 'completed' };
  }) } });
  assert.equal(result.verdict, 'PLAN');
  assert.equal(result.accounting.completedJobs, 10000);
  assert.equal(result.accounting.plannedJobs, 0);
  assert.equal(result.accounting.completedWaves, 10);
  assert.equal(result.waves.every(w => w.status === 'completed'), true);
  assert.equal(result.jobs.every(j => j.status === 'completed' && j.dispatched === false), true);
  assert.equal(result.accounting.completedByThisGuard, 0);
});

test('partial completion is visible and remains a HOLD, not a false completed wave', () => {
  const id = identity(1);
  const result = createWaveProgressGuard({ observedProgress: { jobs: [{ jobId: id.jobId, dotId: id.dotId, wave: id.wave, shard: id.shard, status: 'completed' }] } });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.waves[0].status, 'partial');
  assert.equal(result.waves[0].counts.completed, 1);
  assert.equal(result.waves[0].counts.planned, 999);
});

test('blocks later-wave progress until the previous wave is fully completed', () => {
  const jobs = [
    ...recordsForWave(1, 'completed').slice(0, 999),
    ...recordsForWave(2, 'queued').slice(0, 1)
  ];
  const result = createWaveProgressGuard({ observedProgress: { jobs } });
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.exitCode, EXIT.FAIL);
  assert.ok(result.errors.includes('wave_2_progress_before_wave_1_completion'));
});

test('rejects duplicate, mismatched, invalid, and out-of-range progress evidence', () => {
  const id = identity(1);
  const good = { jobId: id.jobId, dotId: id.dotId, wave: id.wave, shard: id.shard, status: 'queued' };
  assert.equal(createWaveProgressGuard({ observedProgress: { jobs: [good, good] } }).exitCode, EXIT.FAIL);
  assert.equal(createWaveProgressGuard({ observedProgress: { jobs: [{ ...good, wave: 2 }] } }).exitCode, EXIT.FAIL);
  assert.equal(createWaveProgressGuard({ observedProgress: { jobs: [{ ...good, status: 'finished' }] } }).exitCode, EXIT.FAIL);
  assert.equal(createWaveProgressGuard({ totalDots: 9999 }).exitCode, EXIT.FAIL);
});

test('canonical integrity digest verifies and no path performs dispatch', () => {
  const result = createWaveProgressGuard({ observedProgress: { jobs: recordsForWave(1, 'completed') } });
  const { integrity, ...payload } = result;
  assert.equal(integrity.sha256, require('node:crypto').createHash('sha256').update(canonical(payload)).digest('hex'));
  assert.equal(result.dispatchAuthorized, false);
  assert.equal(result.dispatchPerformed, false);
});

test('CLI exposes usage and operational exit codes without dispatch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cascade-wave-guard-'));
  try {
    const script = path.join(__dirname, 'cascade-wave-progress-guard.cjs');
    const usage = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(usage.status, EXIT.USAGE);
    const input = path.join(dir, 'invalid.json');
    fs.writeFileSync(input, '{');
    const operational = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' });
    assert.equal(operational.status, EXIT.OPERATIONAL);
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, EXIT.PLAN);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
