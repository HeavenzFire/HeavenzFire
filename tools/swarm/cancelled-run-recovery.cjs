'use strict';
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.cancelled-run-recovery-plan.v1';
const EXIT = Object.freeze({ PLAN: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const STATUSES = new Set(['cancelled', 'queued', 'failed']);
const PRIORITY = Object.freeze({ cancelled: 0, failed: 1, queued: 2 });

function classifyP0(run) {
  if (!run || run.priority !== 'P0') return null;
  const status = String(run.status || '').toLowerCase();
  return STATUSES.has(status) ? status : null;
}

function recoveryAction(run, status) {
  const id = run.id;
  if (status === 'cancelled') return {
    id: 'inspect-cancellation', priority: 'P0', runId: id,
    action: 'inspect-cancellation-reason-and-upstream-cancellation',
    next: 'check-for-an-active-duplicate-then-request-operator-approved-rerun'
  };
  if (status === 'failed') return {
    id: 'diagnose-failure', priority: 'P0', runId: id,
    action: 'inspect-failed-jobs-and-preserve-failure-evidence',
    next: 'repair-root-cause-then-request-operator-approved-rerun'
  };
  return {
    id: 'review-queued-run', priority: 'P0', runId: id,
    action: 'inspect-queue-age-concurrency-and-runner-capacity',
    next: 'retain-queue-position-or-escalate-to-operator'
  };
}

function createRecoveryPlan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Array.isArray(input.runs)) {
    return { schema: SCHEMA, verdict: 'FAIL', exitCode: EXIT.FAIL, counts: { cancelled: 0, queued: 0, failed: 0 }, actions: [], errors: ['input_runs_missing_or_invalid'], dispatch: false };
  }
  const errors = [], seen = new Set(), selected = [];
  for (const run of input.runs) {
    if (!run || typeof run !== 'object' || !Number.isSafeInteger(run.id) || run.id < 1 || typeof run.priority !== 'string' || typeof run.status !== 'string') {
      errors.push('run_record_invalid');
      continue;
    }
    if (seen.has(run.id)) { errors.push('duplicate_run_id:' + run.id); continue; }
    seen.add(run.id);
    const status = classifyP0(run);
    if (status) selected.push({ run, status });
  }
  selected.sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status] || a.run.id - b.run.id);
  const counts = { cancelled: 0, queued: 0, failed: 0 };
  for (const item of selected) counts[item.status]++;
  const actions = selected.map(({ run, status }) => recoveryAction(run, status));
  const verdict = errors.length ? 'FAIL' : selected.length ? 'HOLD' : 'CLEAR';
  const exitCode = errors.length ? EXIT.FAIL : selected.length ? EXIT.HOLD : EXIT.PLAN;
  return {
    schema: SCHEMA,
    verdict,
    exitCode,
    counts,
    actions,
    errors: errors.sort(),
    dispatch: false,
    policy: 'plan-only; no workflow dispatch, rerun, cancellation, or mutation'
  };
}

function main(argv) {
  try {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--help') {
        process.stdout.write('node cancelled-run-recovery.cjs --input runs.json [--output recovery-plan.json]\\n');
        return EXIT.PLAN;
      }
      if (!argv[i].startsWith('--') || !argv[i + 1] || argv[i + 1].startsWith('--')) throw Error('usage_invalid');
      args[argv[i].slice(2)] = argv[++i];
    }
    if (!args.input) throw Error('usage_requires_input');
    const plan = createRecoveryPlan(JSON.parse(fs.readFileSync(args.input, 'utf8')));
    const output = JSON.stringify(plan, null, 2) + '\\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'w', mode: 0o600 });
    process.stdout.write(output);
    return plan.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { SCHEMA, EXIT, classifyP0, recoveryAction, createRecoveryPlan, main };
