'use strict';

// Fixed Commander allowlist worker. This is one bounded in-process DAG worker,
// not sixteen operating-system processes.
const fs = require('node:fs');
const path = require('node:path');
const { runSixteenRoleField } = require('../../UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs');

async function main() {
  const report = await runSixteenRoleField({
    goal: 'Audit the local Unified Field runtime for current health, evidence-backed defects, verification gates, and safe next steps. Separate observed evidence from assumptions and unknowns.',
    endpoint: 'http://127.0.0.1:11800',
    model: 'heavenzfire-qwen-0.5b',
    maxParallel: 1,
    maxTokens: 256,
    timeoutMs: 90000
  });
  const reportDir = path.join(__dirname, '..', '..', 'UnifiedField', 'QuantumLab', 'reports');
  const runsDir = path.join(reportDir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const json = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(path.join(runsDir, 'commander-' + report.runId + '.json'), json, { flag: 'wx' });
  fs.writeFileSync(path.join(reportDir, 'latest-sixteen-role-run.json'), json);
  process.stdout.write(JSON.stringify({
    runId: report.runId,
    roleCount: report.roleCount,
    counts: report.counts,
    qualityGate: report.qualityGate,
    status: report.status,
    ok: report.ok
  }) + '\n');
  if (!report.qualityGate.passed) process.exitCode = 1;
}

main().catch(error => {
  process.stderr.write(String(error && error.stack || error) + '\n');
  process.exitCode = 2;
});
