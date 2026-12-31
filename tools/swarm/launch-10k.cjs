'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createOrchestrator } = require('../../UnifiedField/LocalOrchestrator/orchestrator.cjs');

function readOption(flag, envName, fallback) {
  const index = process.argv.indexOf(flag);
  const raw = index >= 0 ? process.argv[index + 1] : process.env[envName];
  if (index >= 0 && (raw === undefined || raw.startsWith('--'))) throw new Error('missing_value:' + flag);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value)) throw new Error('invalid_number:' + flag);
  return value;
}

function readStringOption(flag, envName, fallback) {
  const index = process.argv.indexOf(flag);
  const raw = index >= 0 ? process.argv[index + 1] : process.env[envName];
  if (index >= 0 && (!raw || raw.startsWith('--'))) throw new Error('missing_value:' + flag);
  return raw === undefined ? fallback : raw;
}

function outputPath() {
  const index = process.argv.indexOf('--out');
  if (index >= 0) {
    if (!process.argv[index + 1] || process.argv[index + 1].startsWith('--')) throw new Error('missing_value:--out');
    return path.resolve(process.argv[index + 1]);
  }
  return path.resolve(process.env.HF_DOT_OUTPUT_DIR ||
    path.join('artifacts', 'launch-10k', new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid));
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function rssGuardBudgetBytes() {
  const configured = process.env.HF_ORCHESTRATOR_SCALE_RSS_GUARD_BYTES;
  if (configured !== undefined) {
    const value = Number(configured);
    if (!Number.isSafeInteger(value) || value < 256 * 1024 * 1024) throw new Error('scale_rss_guard_invalid');
    return value;
  }
  if (process.platform === 'linux') {
    try {
      const limitText = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
      const current = Number(fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8').trim());
      const limit = limitText === 'max' ? Infinity : Number(limitText);
      if (Number.isFinite(limit) && Number.isFinite(current)) {
        const available = Math.max(0, limit - current);
        return Math.max(256 * 1024 * 1024, Math.floor(available - 512 * 1024 * 1024));
      }
    } catch {}
  }
  return Math.max(256 * 1024 * 1024, Math.floor(os.totalmem() * 0.9 - 512 * 1024 * 1024));
}

function verifyWorkerReceipt(receipt) {
  const { signature, publicKey, ...body } = receipt;
  if (typeof signature !== 'string' || typeof publicKey !== 'string') return false;
  try {
    return crypto.verify(null, Buffer.from(JSON.stringify(body)),
      crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' }),
      Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

async function main() {
  const workers = readOption('--workers', 'HF_ORCHESTRATOR_SCALE_WORKERS', 256);
  const dotCount = readOption('--dots', 'HF_ORCHESTRATOR_SCALE_DOTS', 10000);
  const injectKills = readOption('--inject-kills', 'HF_ORCHESTRATOR_SCALE_KILLS', 64);
  const delayMs = readOption('--delay-ms', 'HF_ORCHESTRATOR_SCALE_DELAY_MS', 30);
  const heartbeatMs = readOption('--heartbeat-ms', 'HF_ORCHESTRATOR_SCALE_HEARTBEAT_MS', 25);
  const leaseMs = readOption('--lease-ms', 'HF_ORCHESTRATOR_SCALE_LEASE_MS', 10000);
  const inferenceSampleLimit = readOption('--inference-samples', 'HF_OLLAMA_SAMPLE_LIMIT', 100);
  const inferenceConcurrency = readOption('--inference-concurrency', 'HF_OLLAMA_CONCURRENCY', 4);
  const inferenceTimeoutMs = readOption('--inference-timeout-ms', 'HF_OLLAMA_TIMEOUT_MS', 10000);
  const serviceId = readStringOption('--service-id', 'HF_DOT_SERVICE_ID', 'launch-10k-default');
  const stateRoot = readStringOption('--state-dir', 'HF_DOT_STATE_DIR', path.join(process.cwd(), 'data', 'swarm-state'));
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(serviceId)) throw new Error('invalid_dot_service_id');
  if (!Number.isInteger(workers) || workers < 1 || workers > 256) throw new Error('scale_workers_must_be_integer_1_to_256');
  if (!Number.isInteger(dotCount) || dotCount < 1 || dotCount > 100000) throw new Error('scale_dots_must_be_integer_1_to_100000');
  if (!Number.isInteger(injectKills) || injectKills < 0 || injectKills > dotCount) throw new Error('scale_kills_out_of_range');
  if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 2000) throw new Error('scale_delay_out_of_range');
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 25 || heartbeatMs > 20000) throw new Error('scale_heartbeat_out_of_range');
  if (!Number.isInteger(leaseMs) || leaseMs < 250 || leaseMs > 60000) throw new Error('scale_lease_out_of_range');
  if (!Number.isInteger(inferenceSampleLimit) || inferenceSampleLimit < 1 || inferenceSampleLimit > 100) throw new Error('inference_sample_limit_out_of_range');
  if (!Number.isInteger(inferenceConcurrency) || inferenceConcurrency < 1 || inferenceConcurrency > 16) throw new Error('inference_concurrency_out_of_range');
  if (!Number.isInteger(inferenceTimeoutMs) || inferenceTimeoutMs < 100 || inferenceTimeoutMs > 120000) throw new Error('inference_timeout_out_of_range');

  const out = outputPath();
  fs.mkdirSync(out, { recursive: true });
  const dataDir = path.join(out, 'orchestrator-state');
  const durableStateDir = path.resolve(stateRoot, serviceId);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(durableStateDir, { recursive: true });
  const app = createOrchestrator({
    provider: 'llama-cpp',
    host: '127.0.0.1',
    port: 18797,
    maxMemoryMb: 4096,
    scaleMaxWorkers: workers,
    ledgerPath: path.join(dataDir, 'tasks.jsonl'),
    workerLeaseLogPath: path.join(dataDir, 'worker-leases.jsonl'),
    admissionJournalPath: path.join(dataDir, 'admission.jsonl')
  });

  const spawnWaveSize = 16;
  const spawnWaveIntervalMs = 50;
  const startupTimeoutMs = 120000;
  const rssGuardBytes = rssGuardBudgetBytes();
  const started = performance.now();
  try {
    const dots = Array.from({ length: dotCount }, (_, index) => ({
      id: serviceId + ':dot-' + String(index + 1).padStart(5, '0'),
      value: index,
      delayMs
    }));
    const result = await app.runScaleDots({
      dots, workers, injectKills, heartbeatMs, leaseMs, maxAttempts: 4,
      spawnWaveSize, spawnWaveIntervalMs, startupTimeoutMs, rssGuardBytes,
      stateDir: durableStateDir
    });
    const completedIds = new Set(result.receipts.map(item => item.dotId));
    const completedDots = dots.filter(dot => completedIds.has(dot.id));
    const inference = process.env.HF_SKIP_SAMPLED_OLLAMA_INFERENCE === '1'
      ? Object.freeze({
          provider: 'supplied-result-only',
          endpoint: null,
          requestedModel: null,
          modelPresent: false,
          assignments: completedDots.length,
          sampledAssignments: Math.min(100, completedDots.length),
          sampledDotIds: completedDots.slice(0, 100).map(dot => dot.id),
          inferenceRequests: 0,
          inferenceEvents: 0,
          inferenceFailures: 0,
          probeFailures: 0,
          latencyMs: { p50: null, p95: null, max: null },
          available: false,
          reason: 'live-model-inference-disabled-supplied-result-mode',
          modelPullPerformed: false
        })
      : await require('../../UnifiedField/PeerLink/ollama-sampled-inference.cjs').runSampledOllamaInference({ dots: completedDots, sampleLimit: inferenceSampleLimit, concurrency: inferenceConcurrency, timeoutMs: inferenceTimeoutMs });
    const durationMs = Number((performance.now() - started).toFixed(3));
    const { receipts, ...poolMetrics } = result;
    const receipt = {
      schema: 'heavenzfire.forked-dot-entrypoint-receipt.v1',
      entrypoint: 'tools/swarm/launch-10k.cjs',
      integratedPool: 'UnifiedField/LocalOrchestrator/forked-dot-pool.cjs',
      executionKind: 'forked-os-process-dots-plus-sampled-model-inference',
      generatedAt: new Date().toISOString(),
      runtime: { node: process.version, platform: process.platform, arch: process.arch, cpuCount: os.cpus().length },
      invocation: {
        argv: process.argv,
        serviceId, stateDir: durableStateDir, workers, dots: dotCount, injectKills, delayMs, heartbeatMs, leaseMs,
        spawnWaveSize, spawnWaveIntervalMs, startupTimeoutMs, rssGuardBytes,
        inferenceSampleLimit, inferenceConcurrency, inferenceTimeoutMs,
        environment: {
          HF_ORCHESTRATOR_SCALE_WORKERS: process.env.HF_ORCHESTRATOR_SCALE_WORKERS || null,
          HF_ORCHESTRATOR_SCALE_DOTS: process.env.HF_ORCHESTRATOR_SCALE_DOTS || null,
          HF_ORCHESTRATOR_SCALE_KILLS: process.env.HF_ORCHESTRATOR_SCALE_KILLS || null,
          HF_ORCHESTRATOR_SCALE_DELAY_MS: process.env.HF_ORCHESTRATOR_SCALE_DELAY_MS || null,
          HF_ORCHESTRATOR_SCALE_HEARTBEAT_MS: process.env.HF_ORCHESTRATOR_SCALE_HEARTBEAT_MS || null,
          HF_ORCHESTRATOR_SCALE_LEASE_MS: process.env.HF_ORCHESTRATOR_SCALE_LEASE_MS || null
        }
      },
      metrics: {
        ...poolMetrics,
        entrypointElapsedMs: durationMs,
        receiptCount: receipts.length,
        exactlyOnce: result.completed === dotCount && result.uniqueReceipts === dotCount && result.verifiedReceipts === dotCount,
        processCountObserved: result.distinctPids,
        workerPeakObserved: result.peakLiveWorkers
      },
      inference: { ...inference, assignmentCount: result.completed, sampledDotIds: completedDots.slice(0, 100).map(dot => dot.id) }
    };

    const payload = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const signature = crypto.sign(null, payload, privateKey);
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
    const summarySignatureVerified = crypto.verify(null, payload, publicKey, signature);
    const workerReceiptsVerified = receipts.length === dotCount && receipts.every(verifyWorkerReceipt);
    const verification = {
      schema: 'heavenzfire.forked-dot-proof-verification.v1',
      receiptSha256: sha256(payload),
      summarySignatureAlgorithm: 'Ed25519',
      summarySignatureVerified,
      workerReceiptsVerified,
      workerReceiptCount: receipts.length,
      verifiedWorkerReceiptCount: receipts.filter(verifyWorkerReceipt).length,
      publicKeySha256: sha256(Buffer.from(publicKeyPem)),
      verifiedAt: new Date().toISOString()
    };

    fs.writeFileSync(path.join(out, 'receipt.json'), payload);
    fs.writeFileSync(path.join(out, 'receipt.sig'), signature.toString('base64') + '\n');
    fs.writeFileSync(path.join(out, 'receipt-public-key.pem'), publicKeyPem);
    fs.writeFileSync(path.join(out, 'worker-receipts.jsonl'), receipts.map(item => JSON.stringify(item)).join('\n') + '\n');
    fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(receipt.metrics, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'receipt-verification.json'), JSON.stringify(verification, null, 2) + '\n');

    process.stdout.write(JSON.stringify({ out, receipt, verification }, null, 2) + '\n');
    if (!summarySignatureVerified || !workerReceiptsVerified ||
        result.completed !== dotCount || result.uniqueReceipts !== dotCount ||
        result.verifiedReceipts !== dotCount || result.errors !== 0 ||
        result.distinctPids < workers || result.peakLiveWorkers < workers ||
        (inference.available && inference.inferenceFailures > 0)) process.exitCode = 2;
  } finally {
    if (app.server && app.server.listening) await new Promise(resolve => app.server.close(resolve));
  }
}

main().catch(error => {
  process.stderr.write(String(error.stack || error) + '\n');
  process.exitCode = 1;
});
// Readiness rerun marker: exercise hosted launch and exact-entrypoint restart on merged HEAD.
