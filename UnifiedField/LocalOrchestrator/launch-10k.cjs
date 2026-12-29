'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOrchestrator } = require('./orchestrator.cjs');

async function main() {
  const workerCount = Number(process.env.HF_ORCHESTRATOR_SCALE_WORKERS || 256);
  const dotCount = Number(process.env.HF_ORCHESTRATOR_SCALE_DOTS || 10000);
  const injectKills = Number(process.env.HF_ORCHESTRATOR_SCALE_KILLS || 64);
  if (!Number.isInteger(workerCount) || workerCount < 1 || workerCount > 256) throw new Error('scale_workers_must_be_1_to_256');
  if (!Number.isInteger(dotCount) || dotCount < 1 || dotCount > 100000) throw new Error('scale_dots_must_be_1_to_100000');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-orchestrator-scale-'));
  const app = createOrchestrator({
    provider: 'llama-cpp', host: '127.0.0.1', port: 18797,
    maxMemoryMb: 4096,
    ledgerPath: path.join(dataDir, 'tasks.jsonl'),
    workerLeaseLogPath: path.join(dataDir, 'worker-leases.jsonl'),
    admissionJournalPath: path.join(dataDir, 'admission.jsonl'),
    scaleMaxWorkers: 256
  });
  try {
    const dots = Array.from({ length: dotCount }, (_, index) => ({ id: 'dot-' + String(index).padStart(5, '0'), value: index }));
    const result = await app.runScaleDots({ dots, workers: workerCount, injectKills, leaseMs: 10000, heartbeatMs: 25, maxAttempts: 4 });
    const { receipts, ...summary } = result;
    process.stdout.write(JSON.stringify({ entrypoint: 'UnifiedField/LocalOrchestrator/launch-10k.cjs', ...summary }) + '\n');
    if (result.completed !== dotCount || result.uniqueReceipts !== dotCount || result.verifiedReceipts !== dotCount || result.errors !== 0) process.exitCode = 2;
  } finally {
    if (app.server && app.server.listening) await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
