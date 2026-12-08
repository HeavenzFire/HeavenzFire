'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { runTenSeedBenchmark } = require('./multiphase-dimension-folding-robustness.cjs');
const report = runTenSeedBenchmark();
const outDir = path.join(__dirname, 'reports');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.join(outDir, 'multiphase-dimension-folding-10seed-' + stamp + '.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
process.stdout.write(JSON.stringify({
  status: 'completed',
  aggregate: report.aggregate,
  baseline: report.baseline,
  reportSha256: report.reportSha256,
  reportPath
}, null, 2) + '\n');
