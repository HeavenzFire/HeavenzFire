'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
function digest(value) { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function verify36PointReport(report) {
  if (!report || report.schema !== 'heavenzfire.azrael.36-point-recursive-field.report.v1') throw new TypeError('unsupported_36_point_report_schema');
  if (!report.iteration || report.iteration.converged !== true) throw new Error('36_point_report_not_converged');
  if (!report.state || !Array.isArray(report.state.points) || report.state.points.length !== 36) throw new Error('36_point_state_invalid');
  if (report.state.pointCount !== 36 || digest(report.state.points) !== report.state.sha256) throw new Error('36_point_state_hash_mismatch');
  const unsigned = { ...report }; delete unsigned.reportSha256;
  if (typeof report.reportSha256 !== 'string' || digest(unsigned) !== report.reportSha256) throw new Error('36_point_report_hash_mismatch');
  if (report.profile?.points !== 36 || report.topology?.nodes !== 36) throw new Error('36_point_profile_mismatch');
  if (report.execution?.networkRequests !== 0 || report.execution?.sensorReads !== 0 || report.execution?.dispatchedTasks !== 0) throw new Error('36_point_execution_boundary_mismatch');
  return Object.freeze({ reportSha256: report.reportSha256, stateSha256: report.state.sha256 });
}
function verifyBenchmarkReport(report) {
  if (!report || report.schema !== 'heavenzfire.azrael.topology-comparison.v1') throw new TypeError('unsupported_topology_benchmark_schema');
  const unsigned = { ...report }; delete unsigned.reportSha256;
  if (typeof report.reportSha256 !== 'string' || digest(unsigned) !== report.reportSha256) throw new Error('topology_benchmark_hash_mismatch');
  const ids = new Set((report.candidates || []).map(c => c.id));
  for (const id of ['36-point-gyroid-braid', '36-node-ring-baseline', '36-node-complete-graph-baseline']) if (!ids.has(id)) throw new Error('topology_benchmark_candidate_missing:' + id);
  if (report.workload?.nodeCount !== 36 || report.workload?.sameSolverAndInitialState !== true) throw new Error('topology_benchmark_workload_mismatch');
  return Object.freeze({ reportSha256: report.reportSha256 });
}
function buildOrchestratorContext(report, benchmark) {
  const r = verify36PointReport(report);
  const b = verifyBenchmarkReport(benchmark);
  const byId = new Map(benchmark.candidates.map(c => [c.id, c]));
  const candidate = byId.get('36-point-gyroid-braid');
  const ring = byId.get('36-node-ring-baseline');
  const complete = byId.get('36-node-complete-graph-baseline');
  const line = 'VERIFIED report+state SHA-256 (report ' + r.reportSha256.slice(0, 12) + '; state ' + r.stateSha256.slice(0, 12) + '). ' +
    '36 nodes (3x12), 177 edges (69 braid+108 mesh); converged ' + report.iteration.iterationsExecuted + '/' + report.iteration.maxIterations +
    ', delta ' + Number(report.iteration.finalMaxDelta).toExponential(2) + ' <= ' + report.iteration.tolerance + '. ' +
    'Same-solver baselines: ring ' + ring.iterations + ' iter, ' + ring.timing.medianMs.toFixed(3) + 'ms; complete ' +
    complete.iterations + ' iter, ' + complete.timing.medianMs.toFixed(3) + 'ms; candidate ' + candidate.timing.medianMs.toFixed(3) +
    'ms. Synthetic only; no physical/quantum measurement or external actions.';
  if (line.length > 350) throw new Error('orchestrator_context_exceeds_350_character_budget');
  return line;
}
if (require.main === module) {
  const input = process.argv[2], benchmarkPath = process.argv[3];
  if (!input || !benchmarkPath) throw new Error('usage: node build-36-point-orchestrator-context.cjs <36-point-report.json> <topology-benchmark.json>');
  const report = JSON.parse(fs.readFileSync(input, 'utf8'));
  const benchmark = JSON.parse(fs.readFileSync(benchmarkPath, 'utf8'));
  process.stdout.write(buildOrchestratorContext(report, benchmark) + '\n');
}
module.exports = { verify36PointReport, verifyBenchmarkReport, buildOrchestratorContext };
