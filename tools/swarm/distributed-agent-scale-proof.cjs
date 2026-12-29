'use strict';
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { runDistributed } = require('./distributed-agent-proof.cjs');

const TOTAL_DOTS = 10000;
const STAGES = [32, 64, 128];
const RESOURCE_CODES = new Set(['EAGAIN', 'ENOMEM', 'EMFILE', 'ENFILE']);
const round = n => Number(n.toFixed(3));

async function runStage(workerCount) {
  const before = process.resourceUsage();
  let peakCoordinatorRssBytes = process.memoryUsage().rss;
  const sampler = setInterval(() => {
    peakCoordinatorRssBytes = Math.max(peakCoordinatorRssBytes, process.memoryUsage().rss);
  }, 20);
  const startedAt = new Date().toISOString();
  const start = process.hrtime.bigint();
  try {
    const proof = await runDistributed({ totalDots: TOTAL_DOTS, workerCount, injectCrash: true, killFraction: 0.25 });
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    const after = process.resourceUsage();
    const summary = {
      workerConcurrencyRequested: workerCount,
      logicalDotsRequested: TOTAL_DOTS,
      logicalDotsCompleted: proof.completedLogicalDots,
      uniqueReceipts: proof.uniqueReceiptDots,
      exactlyOnce: proof.exactlyOnce,
      distinctOsProcessPidsObserved: proof.distinctOsProcessPidsObserved,
      peakConcurrentWorkers: proof.peakConcurrentWorkers,
      workersKilled: proof.workersKilled,
      workerRestarts: proof.workerRestarts,
      heartbeatMessagesObserved: proof.heartbeatMessagesObserved,
      ipcMessagesSent: proof.ipcMessagesSent,
      ipcMessagesReceived: proof.ipcMessagesReceived,
      signedReceiptCount: proof.signedReceiptCount,
      signatureVerificationPassed: proof.signatureVerificationPassed,
      attestationVerified: proof.attestationVerified,
      receiptSetSha256: proof.receiptSetSha256,
      latencyMs: proof.latencyMs,
      durationMs: round(elapsedMs),
      coordinatorPeakRssBytes: peakCoordinatorRssBytes,
      coordinatorCpuUserMs: round((after.userCPUTime - before.userCPUTime) / 1000),
      coordinatorCpuSystemMs: round((after.systemCPUTime - before.systemCPUTime) / 1000),
      startedAt,
      inferenceCount: 0,
      dispatchPerformed: false
    };
    if (!summary.exactlyOnce || !summary.signatureVerificationPassed || !summary.attestationVerified ||
        summary.logicalDotsCompleted !== TOTAL_DOTS || summary.uniqueReceipts !== TOTAL_DOTS ||
        summary.workersKilled < Math.floor(workerCount * 0.25) ||
        summary.workerRestarts !== summary.workersKilled ||
        summary.peakConcurrentWorkers !== workerCount) {
      throw Object.assign(new Error('scale_stage_invariant_failed'), { code: 'EINVARIANT', summary });
    }
    return summary;
  } finally {
    clearInterval(sampler);
  }
}

async function main() {
  const report = {
    schema: 'heavenzfire.distributed-scale-proof.v1',
    host: { platform: process.platform, arch: process.arch, node: process.version, cpuCount: os.cpus().length, totalMemoryBytes: os.totalmem() },
    logicalDotsPerStage: TOTAL_DOTS,
    stages: [],
    stopReason: 'all_requested_stages_completed',
    inferenceCount: 0,
    inferenceClaim: 'none; deterministic CPU work only',
    dispatchPerformed: false
  };
  for (const workers of STAGES) {
    try {
      const stage = await runStage(workers);
      report.stages.push(stage);
      process.stdout.write(JSON.stringify({ stage: workers, verdict: 'PASS', ...stage }) + '\\n');
    } catch (error) {
      const code = error && error.code;
      if (RESOURCE_CODES.has(code)) {
        report.stopReason = 'resource_limit:' + code;
        report.resourceLimitReached = true;
        report.stoppedBeforeWorkerConcurrency = workers;
        break;
      }
      report.stopReason = 'stage_failure:' + String(error && (error.message || error));
      report.failureCode = code || 'UNKNOWN';
      break;
    }
  }
  report.completedStages = report.stages.length;
  report.maxVerifiedWorkerConcurrency = report.stages.length ? report.stages[report.stages.length - 1].workerConcurrencyRequested : 0;
  report.allCompletedStagesExactlyOnce = report.stages.every(s => s.exactlyOnce && s.logicalDotsCompleted === TOTAL_DOTS && s.uniqueReceipts === TOTAL_DOTS);
  const out = path.resolve(process.env.HF_SCALE_PROOF_OUT || 'distributed-scale-proof.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\\n', { flag: 'wx', mode: 0o600 });
  process.stdout.write(JSON.stringify({ verdict: report.allCompletedStagesExactlyOnce && report.stages.length > 0 ? 'PASS' : 'HOLD', reportFile: out, ...report }, null, 2) + '\\n');
  process.exitCode = report.allCompletedStagesExactlyOnce && report.stages.length > 0 ? 0 : 5;
}

if (require.main === module) main().catch(error => {
  process.stderr.write(String(error && (error.stack || error)) + '\\n');
  process.exitCode = 5;
});
module.exports = { runStage, STAGES, TOTAL_DOTS };
