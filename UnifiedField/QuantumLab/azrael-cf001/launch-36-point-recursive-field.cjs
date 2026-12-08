'use strict';

// One-shot launcher: writes a uniquely named, hash-auditable JSON report.
const fs = require('node:fs');
const path = require('node:path');
const { run36PointRecursiveField } = require('./36-point-recursive-field.cjs');

const report = run36PointRecursiveField();
const outDir = path.join(__dirname, 'reports');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.join(outDir, '36-point-recursive-field-' + stamp + '.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
process.stdout.write(JSON.stringify({
  status: 'completed',
  mode: report.mode,
  profile: report.profile,
  topology: report.topology,
  iteration: report.iteration,
  stateSha256: report.state.sha256,
  reportSha256: report.reportSha256,
  reportPath
}, null, 2) + '\n');
