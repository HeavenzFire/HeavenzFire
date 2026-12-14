'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const TOTAL = 72;

function shardFor(file) {
  const hex = crypto.createHash('sha256').update(file).digest('hex').slice(0, 8);
  return parseInt(hex, 16) % TOTAL;
}

function runWorker(id) {
  const filesResult = spawnSync('git', ['ls-files'], { encoding: 'utf8' });
  if (filesResult.status !== 0) throw new Error('git ls-files failed: ' + filesResult.stderr);
  const files = filesResult.stdout.split(/\r?\n/).filter(Boolean);
  const assigned = files.filter(file => shardFor(file) === id);
  const checked = [];
  const failures = [];

  for (const file of assigned) {
    const ext = path.extname(file).toLowerCase();
    if (['.js', '.cjs', '.mjs'].includes(ext)) {
      const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      checked.push(file);
      if (result.status !== 0) failures.push({ file, check: 'node --check', detail: (result.stderr || result.stdout || '').slice(0, 3000) });
    } else if (ext === '.json') {
      checked.push(file);
      try { JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
      catch (error) { failures.push({ file, check: 'JSON.parse', detail: error.message }); }
    }
  }

  const report = {
    schema: 'heavenzfire.github-worker-report.v1',
    worker_id: id,
    worker_count: TOTAL,
    shard: id + '/' + TOTAL,
    repository_file_count: files.length,
    assigned_file_count: assigned.length,
    checked_file_count: checked.length,
    checked_files: checked,
    failures,
    status: failures.length ? 'failed' : 'passed',
    execution_kind: 'github-hosted-static-validation-worker'
  };
  fs.mkdirSync('worker-reports', { recursive: true });
  fs.writeFileSync(path.join('worker-reports', 'worker-' + String(id).padStart(2, '0') + '.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ worker_id: id, assigned: assigned.length, checked: checked.length, failures: failures.length, status: report.status, failure_details: failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}

function aggregate(directory) {
  const files = fs.readdirSync(directory).filter(name => /^worker-\d{2}\.json$/.test(name));
  const reports = files.map(name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')));
  const ids = new Set(reports.map(report => report.worker_id));
  const missing = Array.from({ length: TOTAL }, (_, index) => index).filter(id => !ids.has(id));
  const failed = reports.filter(report => report.status !== 'passed');
  const summary = {
    schema: 'heavenzfire.github-worker-aggregate.v1',
    expected_workers: TOTAL,
    received_reports: reports.length,
    unique_workers: ids.size,
    missing_worker_ids: missing,
    failed_worker_ids: failed.map(report => report.worker_id),
    failure_details: failed.flatMap(report => report.failures.map(failure => ({ worker_id: report.worker_id, ...failure }))),
    total_files_checked: reports.reduce((sum, report) => sum + report.checked_file_count, 0),
    total_failures: reports.reduce((sum, report) => sum + report.failures.length, 0),
    status: reports.length === TOTAL && ids.size === TOTAL && missing.length === 0 && failed.length === 0 ? 'passed' : 'failed'
  };
  fs.writeFileSync('worker-reports/aggregate.json', JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  if (summary.status !== 'passed') process.exitCode = 1;
}

if (process.argv[2] === '--aggregate') aggregate(process.argv[3] || 'worker-reports');
else {
  const id = Number(process.env.WORKER_ID);
  if (!Number.isInteger(id) || id < 0 || id >= TOTAL) throw new Error('WORKER_ID must be an integer from 0 to 71');
  runWorker(id);
}
