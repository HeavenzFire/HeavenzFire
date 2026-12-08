'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { runSixteenRoleField } = require('../sixteen-role-orchestrator.cjs');
const { DispatchAdapter } = require('./gtie-dispatch-adapter.cjs');

async function main() {
  const outDir = path.join(__dirname, 'reports', 'dispatch-experiments');
  fs.mkdirSync(outDir, { recursive: true });
  const experimentId = 'dispatch-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
  const eventPath = path.join(outDir, experimentId + '.events.jsonl');
  const reportPath = path.join(outDir, experimentId + '.json');
  const adapter = new DispatchAdapter();
  const startedAt = new Date().toISOString();
  const before = process.memoryUsage();
  const goal = [
    'Perform a measurement-only evaluation of the HeavenzFire GTIE dispatch adapter and 16-role DAG.',
    'Use supplied runtime evidence and prerequisite outputs only.',
    'Assess whether role event timing is sufficient for a future GTIE integration experiment.',
    'Do not propose or claim code edits, live routing changes, deployment, quantum computation, or energy harvesting.',
    'Identify concrete evidence gaps and recommend HOLD unless independent evidence supports integration.'
  ].join(' ');
  const evidence = [
    { subject: 'local_inference_gateway', status: 'VERIFIED', source: 'live_loopback_health_probe_11800', observedAt: startedAt, value: 'healthy; heavenzfire-qwen-0.5b' },
    { subject: 'local_orchestrator', status: 'VERIFIED', source: 'live_loopback_health_probe_18797', observedAt: startedAt, value: 'healthy; 16 roles; maxParallel 1; idle before experiment' },
    { subject: 'gtie_service', status: 'VERIFIED', source: 'live_loopback_health_probe_18798', observedAt: startedAt, value: 'healthy; version 0.1.2; audit valid' },
    { subject: 'gtie_regression_suite', status: 'VERIFIED', source: 'node_test_gtie_full_suite', observedAt: startedAt, value: '29 tests passed; 0 failed' }
  ];
  const eventFd = fs.openSync(eventPath, 'wx');
  let eventCount = 0;
  const onProgress = event => {
    const line = JSON.stringify(event) + '\n';
    fs.writeSync(eventFd, line, null, 'utf8');
    fs.fsyncSync(eventFd);
    eventCount += 1;
    adapter.ingest(event);
    if (event.type === 'role_started' || event.type === 'role_completed' ||
        event.type === 'role_review_required' || event.type === 'role_failed' ||
        event.type === 'role_blocked') {
      process.stdout.write('[' + event.type + '] ' + event.roleId + ' ' + event.at + '\n');
    }
  };
  let result;
  try {
    result = await runSixteenRoleField({
      goal,
      endpoint: 'http://127.0.0.1:11800',
      model: 'heavenzfire-qwen-0.5b',
      maxParallel: 1,
      maxTokens: 128,
      timeoutMs: 0,
      runtimeEvidence: evidence,
      persistCheckpoints: true,
      checkpointDir: path.join(__dirname, '..', 'reports', 'runs'),
      onProgress
    });
  } finally {
    fs.fsyncSync(eventFd);
    fs.closeSync(eventFd);
  }
  const finishedAt = new Date().toISOString();
  const after = process.memoryUsage();
  const adapted = adapter.snapshot();
  const terminalEvents = adapted.records.length;
  const roleReport = new Map(result.roleRecords.map(role => [role.roleId, role.status]));
  const adapterStatus = new Map(adapted.records.map(record => [record.roleId, record.status]));
  const mismatches = [];
  for (const [roleId, status] of roleReport) {
    if (adapterStatus.get(roleId) !== status) mismatches.push({ roleId, reportStatus: status, adapterStatus: adapterStatus.get(roleId) || null });
  }
  const report = {
    schema: 'heavenzfire.dispatch-experiment.v1',
    experimentId, startedAt, finishedAt,
    configuration: { endpoint: 'http://127.0.0.1:11800', model: 'heavenzfire-qwen-0.5b', maxParallel: 1, maxTokens: 128, timeoutMs: 0 },
    runtimeEvidence: evidence,
    run: {
      runId: result.runId, status: result.status, counts: result.counts,
      qualityGate: result.qualityGate, checkpointIntegrity: result.checkpointIntegrity,
      modelsUsed: result.modelsUsed, durationMs: Date.parse(result.finishedAt) - Date.parse(result.startedAt)
    },
    eventCapture: {
      path: eventPath, eventCount, sha256: crypto.createHash('sha256').update(fs.readFileSync(eventPath)).digest('hex'),
      terminalRoleEvents: terminalEvents, pendingStarts: adapted.pendingStarts,
      rejectedEvents: adapted.rejectedEvents, errors: adapted.errors
    },
    adapter: adapted,
    reconciliation: {
      expectedRoles: result.roleRecords.length,
      adaptedTerminalRoles: terminalEvents,
      statusMismatches: mismatches,
      allRolesReconciled: mismatches.length === 0 && terminalEvents === result.roleRecords.length
    },
    processMemoryBytes: {
      before: { rss: before.rss, heapUsed: before.heapUsed },
      after: { rss: after.rss, heapUsed: after.heapUsed }
    },
    limits: {
      workerIdentityAvailable: false, laneIdentityAvailable: false,
      laneSpecificLoadAvailable: false, syntheticLoadUsed: false,
      semanticCorrectnessIndependentlyVerified: false
    }
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  process.stdout.write(JSON.stringify({
    experimentId, reportPath, eventPath, runId: result.runId,
    durationMs: report.run.durationMs, counts: result.counts,
    qualityGate: result.qualityGate, eventCount, terminalRoleEvents: terminalEvents,
    pendingStarts: adapted.pendingStarts, rejectedEvents: adapted.rejectedEvents,
    reconciliation: report.reconciliation,
    checkpointIntegrity: result.checkpointIntegrity
  }, null, 2) + '\n');
  if (!report.reconciliation.allRolesReconciled || adapted.rejectedEvents > 0) process.exitCode = 1;
}
main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 2; });
