'use strict';

// One-shot launcher for the bounded multiphase dimension-folding GNN experiment.
const fs = require('node:fs');
const path = require('node:path');
const { runMultiphaseDimensionFolding } = require('./multiphase-dimension-folding-gnn.cjs');

const report = runMultiphaseDimensionFolding();
const outDir = path.join(__dirname, 'reports');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.join(outDir, 'multiphase-dimension-folding-' + stamp + '.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
process.stdout.write(JSON.stringify({
  status: 'completed',
  mode: report.mode,
  architecture: report.architecture,
  training: report.training,
  reportSha256: report.reportSha256,
  reportPath
}, null, 2) + '\n');
