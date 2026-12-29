'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createCascadePlan, EXIT, TOTAL_DOTS, WAVES, SHARDS_PER_WAVE,
  DOTS_PER_SHARD, DOTS_WORKERS
} = require('./cascade-cohort-planner.cjs');

function digest(value) {
  return require('node:crypto').createHash('sha256').update(value).digest('hex');
}

test('creates exact deterministic 10k waves, shards, jobs, and Dots assignments', () => {
  const first = createCascadePlan();
  const second = createCascadePlan();
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'PLAN');
  assert.equal(first.exitCode, EXIT.PLAN);
  assert.equal(first.cohort.totalDots, TOTAL_DOTS);
  assert.equal(first.jobs.length, TOTAL_DOTS);
  assert.equal(first.waves.length, WAVES);
  assert.equal(first.cohort.totalShards, WAVES * SHARDS_PER_WAVE);
  assert.equal(first.jobs[0].dotId, 'dot-00001');
  assert.equal(first.jobs.at(-1).dotId, 'dot-10000');
  assert.equal(first.jobs.at(-1).jobId, 'cascade-job-10000');
  assert.equal(first.waves.every(w => w.shards.length === SHARDS_PER_WAVE), true);
  assert.equal(first.waves.every(w => w.shards.every(s => s.dotIds.length === DOTS_PER_SHARD)), true);
  assert.equal(first.jobs.every(j => j.status === 'planned' && j.queueState === 'not-submitted' && !j.dispatched), true);
  assert.equal(new Set(first.jobs.map(j => j.dotId)).size, TOTAL_DOTS);
  assert.equal(new Set(first.jobs.map(j => j.dotsWorker)).size, DOTS_WORKERS);
  assert.equal(first.accounting.plannedQueuedJobs, 0);
  assert.equal(first.accounting.observedQueuedJobs, 0);
  assert.equal(first.accounting.dispatchedJobs, 0);
  assert.equal(first.accounting.completedByThisPlan, 0);
});

test('10k no-inference path remains honest and deterministic', () => {
  const plan = createCascadePlan({ totalDots: 10000 });
  assert.equal(plan.jobs.length, 10000);
  assert.equal(plan.inference.supplied, false);
  assert.equal(plan.inference.inferenceCount, 0);
  assert.equal(plan.inference.assignmentCount, 0);
  assert.equal(plan.accounting.observedJobs, 0);
  assert.equal(plan.accounting.observedQueuedJobs, 0);
  assert.equal(plan.dispatchPerformed, false);
});

test('10k observed-inference path counts one inference and its assignments separately', () => {
  const plan = createCascadePlan({
    inferenceReceipt: {
      inferenceId: 'observed-inference-001', provider: 'external', inferenceCount: 1,
      assignmentCount: 100, resultSha256: digest('observed model result')
    }
  });
  assert.equal(plan.jobs.length, 10000);
  assert.equal(plan.inference.inferenceCount, 1);
  assert.equal(plan.inference.assignmentCount, 100);
  assert.equal(plan.inference.status, 'observed-result-receipt');
  assert.equal(plan.accounting.dispatchedJobs, 0);
});

test('observed queued jobs are counted only from explicit queue evidence', () => {
  const plan = createCascadePlan({ observedQueue: { jobs: [
    { id: 'q-1', status: 'queued' }, { id: 'q-2', status: 'in_progress' },
    { id: 'q-3', status: 'completed' }, { id: 'q-4', status: 'failed' }
  ] } });
  assert.equal(plan.verdict, 'HOLD');
  assert.equal(plan.exitCode, EXIT.HOLD);
  assert.equal(plan.accounting.observedJobs, 4);
  assert.equal(plan.accounting.observedQueuedJobs, 1);
  assert.equal(plan.accounting.observedInProgressJobs, 1);
  assert.equal(plan.accounting.observedCompletedJobs, 1);
  assert.equal(plan.accounting.observedFailedJobs, 1);
  assert.equal(plan.accounting.plannedQueuedJobs, 0);
  assert.equal(plan.accounting.dispatchedJobs, 0);
});

test('rejects malformed queue, duplicate IDs, and invalid inference receipts', () => {
  assert.equal(createCascadePlan({ observedQueue: {} }).exitCode, EXIT.FAIL);
  assert.equal(createCascadePlan({ observedQueue: { jobs: [
    { id: 'same', status: 'queued' }, { id: 'same', status: 'failed' }
  ] } }).exitCode, EXIT.FAIL);
  assert.equal(createCascadePlan({ inferenceReceipt: {
    inferenceId: 'x', provider: 'external', inferenceCount: 100, assignmentCount: 100,
    resultSha256: digest('x')
  } }).exitCode, EXIT.FAIL);
  assert.equal(createCascadePlan({ totalDots: 9999 }).exitCode, EXIT.FAIL);
});

test('plan integrity digest verifies canonical payload', () => {
  const plan = createCascadePlan();
  const { integrity, ...payload } = plan;
  assert.equal(integrity.sha256, require('node:crypto').createHash('sha256').update(
    require('./cascade-cohort-planner.cjs').canonical(payload)
  ).digest('hex'));
});
