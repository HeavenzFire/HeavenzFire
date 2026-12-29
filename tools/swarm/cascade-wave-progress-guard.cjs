'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.cascade-wave-progress-guard.v1';
const EXIT = Object.freeze({ PLAN: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const WAVES = 10;
const SHARDS_PER_WAVE = 10;
const DOTS_PER_SHARD = 100;
const DOTS_PER_WAVE = SHARDS_PER_WAVE * DOTS_PER_SHARD;
const TOTAL_DOTS = WAVES * DOTS_PER_WAVE;
const STATES = new Set(['queued', 'running', 'completed']);

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function identity(ordinal) {
  const wave = Math.floor((ordinal - 1) / DOTS_PER_WAVE) + 1;
  const withinWave = (ordinal - 1) % DOTS_PER_WAVE;
  const shard = Math.floor(withinWave / DOTS_PER_SHARD) + 1;
  const slot = withinWave % DOTS_PER_SHARD + 1;
  return {
    ordinal,
    jobId: 'cascade-job-' + String(ordinal).padStart(5, '0'),
    dotId: 'dot-' + String(ordinal).padStart(5, '0'),
    wave,
    shard,
    slot
  };
}

function emptyCounts() {
  return { planned: 0, queued: 0, running: 0, completed: 0 };
}

function summarizeWave(wave, jobs) {
  const shards = [];
  for (let shard = 1; shard <= SHARDS_PER_WAVE; shard++) {
    const members = jobs.filter(job => job.wave === wave && job.shard === shard);
    const counts = emptyCounts();
    for (const job of members) counts[job.status]++;
    counts.planned = DOTS_PER_SHARD - members.length;
    const status = counts.completed === DOTS_PER_SHARD ? 'completed'
      : counts.running ? 'running'
      : counts.queued ? 'queued'
      : counts.completed ? 'partial'
      : 'planned';
    shards.push({ shard, status, counts, observedJobs: members.length });
  }
  const counts = emptyCounts();
  for (const shard of shards) for (const state of Object.keys(counts)) counts[state] += shard.counts[state];
  const status = counts.completed === DOTS_PER_WAVE ? 'completed'
    : counts.running ? 'running'
    : counts.queued ? 'queued'
    : counts.completed ? 'partial'
    : 'planned';
  return { wave, status, counts, shards };
}

function createWaveProgressGuard(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failure(['input_must_be_an_object']);
  const errors = [];
  if (input.totalDots !== undefined && input.totalDots !== TOTAL_DOTS) errors.push('total_dots_must_equal_10000');
  if (input.waveCount !== undefined && input.waveCount !== WAVES) errors.push('wave_count_is_fixed_at_10');
  if (input.shardsPerWave !== undefined && input.shardsPerWave !== SHARDS_PER_WAVE) errors.push('shards_per_wave_is_fixed_at_10');
  if (input.dotsPerShard !== undefined && input.dotsPerShard !== DOTS_PER_SHARD) errors.push('dots_per_shard_is_fixed_at_100');

  const supplied = input.observedProgress !== undefined && input.observedProgress !== null;
  const records = supplied && input.observedProgress && Array.isArray(input.observedProgress.jobs)
    ? input.observedProgress.jobs : [];
  if (supplied && (!input.observedProgress || typeof input.observedProgress !== 'object' ||
      Array.isArray(input.observedProgress) || !Array.isArray(input.observedProgress.jobs))) {
    errors.push('observed_progress_jobs_missing_or_invalid');
  }

  const seen = new Set();
  const observed = [];
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        typeof record.jobId !== 'string' || typeof record.dotId !== 'string' ||
        !Number.isSafeInteger(record.wave) || !Number.isSafeInteger(record.shard) ||
        !STATES.has(record.status)) {
      errors.push('observed_progress_record_invalid');
      continue;
    }
    const match = /^cascade-job-(\d{5})$/.exec(record.jobId);
    const ordinal = match ? Number(match[1]) : 0;
    if (!ordinal || ordinal > TOTAL_DOTS) {
      errors.push('observed_progress_job_id_out_of_range');
      continue;
    }
    const expected = identity(ordinal);
    if (record.jobId !== expected.jobId || record.dotId !== expected.dotId ||
        record.wave !== expected.wave || record.shard !== expected.shard) {
      errors.push('observed_progress_identity_mismatch:' + record.jobId);
      continue;
    }
    if (seen.has(record.jobId)) {
      errors.push('observed_progress_duplicate_job:' + record.jobId);
      continue;
    }
    seen.add(record.jobId);
    observed.push({ ...expected, status: record.status });
  }

  const byWave = Array.from({ length: WAVES }, (_, i) => summarizeWave(i + 1, observed));
  for (let wave = 2; wave <= WAVES; wave++) {
    const current = byWave[wave - 1];
    if (current.counts.queued + current.counts.running + current.counts.completed > 0) {
      const prior = byWave[wave - 2];
      if (prior.counts.completed !== DOTS_PER_WAVE) {
        errors.push('wave_' + wave + '_progress_before_wave_' + (wave - 1) + '_completion');
      }
    }
  }

  if (errors.length) return failure(errors);
  const counts = emptyCounts();
  counts.planned = TOTAL_DOTS - observed.length;
  for (const job of observed) counts[job.status]++;
  const completedWaves = byWave.filter(w => w.status === 'completed').length;
  const activeWaves = byWave.filter(w => w.status === 'queued' || w.status === 'running').length;
  const verdict = counts.queued || counts.running || (counts.completed > 0 && counts.planned > 0) ? 'HOLD' : 'PLAN';
  const observedById = new Map(observed.map(job => [job.jobId, job]));
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    cohort: {
      totalDots: TOTAL_DOTS,
      waves: WAVES,
      shardsPerWave: SHARDS_PER_WAVE,
      totalShards: WAVES * SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      dotsPerWave: DOTS_PER_WAVE
    },
    accounting: {
      observedProgressSupplied: supplied,
      observedJobs: observed.length,
      plannedJobs: counts.planned,
      queuedJobs: counts.queued,
      runningJobs: counts.running,
      completedJobs: counts.completed,
      completedWaves,
      activeWaves,
      dispatchedJobs: 0,
      completedByThisGuard: 0,
      note: 'only explicitly supplied progress records are counted; absent jobs remain planned; this guard never dispatches'
    },
    waves: byWave,
    jobs: Array.from({ length: TOTAL_DOTS }, (_, i) => {
      const id = identity(i + 1);
      const found = observedById.get(id.jobId);
      return { ...id, status: found ? found.status : 'planned', dispatched: false };
    })
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}

function failure(errors) {
  const payload = {
    schema: SCHEMA, verdict: 'FAIL', exitCode: EXIT.FAIL,
    planOnly: true, dispatchPerformed: false, dispatchAuthorized: false,
    errors: [...new Set(errors)].sort(),
    cohort: { totalDots: 0, waves: 0, shardsPerWave: 0, totalShards: 0, dotsPerShard: 0 },
    accounting: { observedJobs: 0, plannedJobs: 0, queuedJobs: 0, runningJobs: 0, completedJobs: 0, dispatchedJobs: 0 },
    waves: [], jobs: []
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}


function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] ||
        argv[i + 1].startsWith('--') || args[argv[i].slice(2)]) throw new Error('usage_invalid');
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node cascade-wave-progress-guard.cjs --input progress.json [--output guard.json]\\n');
      return EXIT.PLAN;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createWaveProgressGuard(input);
    const output = JSON.stringify(result, null, 2) + '\\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { parseArgs, main, SCHEMA, EXIT, WAVES, SHARDS_PER_WAVE, DOTS_PER_SHARD, DOTS_PER_WAVE, TOTAL_DOTS, canonical, sha256, identity, summarizeWave, createWaveProgressGuard };
