'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.cascade-dispatch-cohort-plan.v1';
const EXIT = Object.freeze({ PLAN: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const TOTAL_DOTS = 10000;
const WAVES = 10;
const SHARDS_PER_WAVE = 10;
const DOTS_PER_SHARD = 100;
const DOTS_WORKERS = 16;
const QUEUE_STATES = new Set(['queued', 'in_progress', 'completed', 'failed', 'cancelled']);

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function validateObservedQueue(snapshot) {
  const counts = { queued: 0, inProgress: 0, completed: 0, failed: 0, cancelled: 0 };
  if (snapshot === undefined || snapshot === null) {
    return { supplied: false, observedJobs: 0, counts, errors: [] };
  }
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || !Array.isArray(snapshot.jobs)) {
    return { supplied: true, observedJobs: 0, counts, errors: ['observed_queue_jobs_missing_or_invalid'] };
  }
  const errors = [];
  const seen = new Set();
  for (const job of snapshot.jobs) {
    if (!job || typeof job !== 'object' || Array.isArray(job) ||
        (typeof job.id !== 'string' && !Number.isSafeInteger(job.id)) || String(job.id).trim() === '' ||
        typeof job.status !== 'string' || !QUEUE_STATES.has(job.status)) {
      errors.push('observed_queue_record_invalid');
      continue;
    }
    const id = String(job.id);
    if (seen.has(id)) {
      errors.push('observed_queue_duplicate_job_id:' + id);
      continue;
    }
    seen.add(id);
    if (job.status === 'queued') counts.queued++;
    else if (job.status === 'in_progress') counts.inProgress++;
    else if (job.status === 'completed') counts.completed++;
    else if (job.status === 'failed') counts.failed++;
    else counts.cancelled++;
  }
  return { supplied: true, observedJobs: seen.size, counts, errors: errors.sort() };
}

function validateInference(inference) {
  if (inference === undefined || inference === null) {
    return { supplied: false, inferenceCount: 0, assignmentCount: 0, status: 'not-provided', digest: null, errors: [] };
  }
  if (!inference || typeof inference !== 'object' || Array.isArray(inference) ||
      typeof inference.inferenceId !== 'string' || !inference.inferenceId.trim() ||
      typeof inference.provider !== 'string' || !inference.provider.trim() ||
      !Number.isSafeInteger(inference.inferenceCount) || inference.inferenceCount < 1 ||
      !Number.isSafeInteger(inference.assignmentCount) || inference.assignmentCount < 0 ||
      typeof inference.resultSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(inference.resultSha256)) {
    return { supplied: true, inferenceCount: 0, assignmentCount: 0, status: 'invalid', digest: null, errors: ['observed_inference_receipt_invalid'] };
  }
  const body = {
    inferenceId: inference.inferenceId,
    provider: inference.provider,
    inferenceCount: inference.inferenceCount,
    assignmentCount: inference.assignmentCount,
    resultSha256: inference.resultSha256
  };
  if (inference.inferenceCount !== 1) {
    return { supplied: true, ...body, status: 'invalid', digest: sha256(canonical(body)), errors: ['inference_count_must_count_events_not_dot_assignments'] };
  }
  return { supplied: true, ...body, status: 'observed-result-receipt', digest: sha256(canonical(body)), errors: [] };
}

function createCascadePlan(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return failure(['input_must_be_an_object']);
  }
  const errors = [];
  if (input.totalDots !== undefined && input.totalDots !== TOTAL_DOTS) errors.push('total_dots_must_equal_10000');
  if (input.waveCount !== undefined && input.waveCount !== WAVES) errors.push('wave_count_is_fixed_at_10');
  if (input.shardsPerWave !== undefined && input.shardsPerWave !== SHARDS_PER_WAVE) errors.push('shards_per_wave_is_fixed_at_10');
  if (input.dotsPerShard !== undefined && input.dotsPerShard !== DOTS_PER_SHARD) errors.push('dots_per_shard_is_fixed_at_100');

  const queue = validateObservedQueue(input.observedQueue);
  const inference = validateInference(input.inferenceReceipt);
  errors.push(...queue.errors, ...inference.errors);
  if (errors.length) return failure(errors);

  const waves = [];
  const jobs = [];
  for (let waveIndex = 0; waveIndex < WAVES; waveIndex++) {
    const shards = [];
    for (let shardIndex = 0; shardIndex < SHARDS_PER_WAVE; shardIndex++) {
      const dotIds = [];
      for (let slot = 0; slot < DOTS_PER_SHARD; slot++) {
        const ordinal = waveIndex * SHARDS_PER_WAVE * DOTS_PER_SHARD + shardIndex * DOTS_PER_SHARD + slot + 1;
        const dotId = 'dot-' + String(ordinal).padStart(5, '0');
        const job = {
          jobId: 'cascade-job-' + String(ordinal).padStart(5, '0'),
          dotId,
          wave: waveIndex + 1,
          shard: shardIndex + 1,
          slot: slot + 1,
          dotsWorker: 'dots-' + String(((ordinal - 1) % DOTS_WORKERS) + 1).padStart(2, '0'),
          status: 'planned',
          queueState: 'not-submitted',
          dispatched: false
        };
        jobs.push(job);
        dotIds.push(dotId);
      }
      shards.push({ shard: shardIndex + 1, plannedJobs: DOTS_PER_SHARD, dotIds });
    }
    waves.push({ wave: waveIndex + 1, plannedJobs: SHARDS_PER_WAVE * DOTS_PER_SHARD, shards });
  }

  const observed = queue.counts;
  const observedPending = observed.queued + observed.inProgress;
  const verdict = observedPending || observed.failed || observed.cancelled ? 'HOLD' : 'PLAN';
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    cohort: {
      totalDots: TOTAL_DOTS,
      plannedJobs: jobs.length,
      waves: WAVES,
      shardsPerWave: SHARDS_PER_WAVE,
      totalShards: WAVES * SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      dotsWorkers: DOTS_WORKERS
    },
    accounting: {
      plannedJobs: jobs.length,
      plannedQueuedJobs: 0,
      observedQueueSupplied: queue.supplied,
      observedJobs: queue.observedJobs,
      observedQueuedJobs: observed.queued,
      observedInProgressJobs: observed.inProgress,
      observedCompletedJobs: observed.completed,
      observedFailedJobs: observed.failed,
      observedCancelledJobs: observed.cancelled,
      dispatchedJobs: 0,
      completedByThisPlan: 0,
      note: 'planned jobs are not submitted to a queue; observed queue counts come only from the supplied snapshot'
    },
    inference,
    waves,
    jobs
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}

function failure(errors) {
  const payload = {
    schema: SCHEMA,
    verdict: 'FAIL',
    exitCode: EXIT.FAIL,
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    errors: [...new Set(errors)].sort(),
    cohort: { totalDots: 0, plannedJobs: 0, waves: 0, totalShards: 0 },
    accounting: { plannedJobs: 0, plannedQueuedJobs: 0, observedJobs: 0, observedQueuedJobs: 0, dispatchedJobs: 0, completedByThisPlan: 0 },
    waves: [],
    jobs: []
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith('--') || args[argv[i]]) {
      throw new Error('usage_invalid');
    }
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node cascade-cohort-planner.cjs --input request.json [--output plan.json]\n');
      return EXIT.PLAN;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const plan = createCascadePlan(input);
    const output = JSON.stringify(plan, null, 2) + '\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return plan.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { SCHEMA, EXIT, TOTAL_DOTS, WAVES, SHARDS_PER_WAVE, DOTS_PER_SHARD, DOTS_WORKERS, canonical, sha256, validateObservedQueue, validateInference, createCascadePlan, parseArgs, main };
