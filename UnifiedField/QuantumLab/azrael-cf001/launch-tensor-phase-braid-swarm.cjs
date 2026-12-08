'use strict';

// Explicit one-shot launcher for the bounded local swarm simulation.
const fs = require('node:fs');
const path = require('node:path');
const { runTensorPhaseBraidSwarm } = require('./tensor-phase-braid-swarm.cjs');

const report = runTensorPhaseBraidSwarm();
const outDir = path.join(__dirname, 'reports');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.join(outDir, 'tensor-phase-braid-swarm-' + stamp + '.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
process.stdout.write(JSON.stringify({
  status: 'completed',
  mode: report.mode,
  topology: report.topology,
  swarm: {
    logicalWorkers: report.swarm.logicalWorkers,
    completed: report.swarm.completed,
    externalActions: report.swarm.externalActions,
    networkRequests: report.swarm.networkRequests
  },
  phaseOrderParameter: report.phase.orderParameter,
  finalSignalL1Energy: report.signal.finalL1Energy,
  reportSha256: report.reportSha256,
  reportPath
}, null, 2) + '\n');
