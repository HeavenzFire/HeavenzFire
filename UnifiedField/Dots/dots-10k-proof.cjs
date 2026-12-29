'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createDotsInferenceLedger } = require('./dots-inference-ledger.cjs');
const { createDotsCore, canonicalJson: dotsCanonicalJson } = require('./dots-core.cjs');

const ZERO_HASH = '0'.repeat(64);
const MAX_LEDGER_BYTES = 8 * 1024 * 1024;
const LEDGER_FIELDS = ['sequence','timestamp','workerId','model','phase','taskId','promptHash','promptLength','responseHash','responseLength','latencyMs','previousHash','hash'];

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}
function canonicalJson(value) { return JSON.stringify(canonical(value)); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function percentile(sorted, p) {
  return sorted.length ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] : 0;
}

function runLogicalDotsProof({ count = 10000 } = {}) {
  if (!Number.isSafeInteger(count) || count !== 10000) throw new Error('proof_requires_exactly_10000_logical_dots');
  const memoryBefore = process.memoryUsage();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dots-logical-10k-'));
  const journalPath = path.join(tempDir, 'dots-events.jsonl');
  const keyPair = crypto.generateKeyPairSync('ed25519');
  let idCounter = 0;
  const core = createDotsCore({
    journalPath,
    ownerPublicKeyPem: keyPair.publicKey.export({ type: 'spki', format: 'pem' }),
    idFactory: () => 'logical-dot-' + String(++idCounter).padStart(5, '0'),
    leaseMs: 300000
  });
  const started = performance.now();
  const latencies = new Array(count);
  let previousHash = ZERO_HASH, completed = 0, errors = 0, stateHash = ZERO_HASH;
  let coreJournalHeadHash = ZERO_HASH, journalBytes = 0;
  try {
    for (let i = 0; i < count; i += 1) {
      const taskStarted = performance.now();
      const taskId = 'logical-dot-' + String(i + 1).padStart(5, '0');
      try {
        const task = core.createTask({
          title: 'Synthetic logical Dots proof ' + (i + 1),
          type: 'review',
          input: { sequence: i + 1 },
          idempotencyKey: taskId
        });
        const issuedAt = Date.now();
        const approval = {
          approvedBy: 'logical-proof-owner',
          reason: 'Synthetic single-process 10k benchmark',
          issuedAt,
          expiresAt: issuedAt + 30000
        };
        const payload = core.approvalPayload(task.id, approval);
        approval.signature = crypto.sign(null, Buffer.from(dotsCanonicalJson(payload)), keyPair.privateKey).toString('base64');
        core.approveTask(task.id, approval);
        const lease = core.claimNext('logical-worker');
        if (!lease || lease.id !== task.id) throw new Error('logical_dot_claim_failed');
        const finished = core.completeTask(task.id, 'logical-worker', lease.leaseGeneration, { ok: true, sequence: i + 1 });
        if (finished.status !== 'completed') throw new Error('logical_dot_completion_failed');
        const event = {
          sequence: i + 1,
          taskId,
          brain: 'logical-in-process',
          state: 'completed',
          previousHash
        };
        previousHash = sha256(canonicalJson(event));
        stateHash = previousHash;
        completed += 1;
      } catch {
        errors += 1;
      }
      latencies[i] = Math.max(0, performance.now() - taskStarted);
    }
    const coreStatus = core.status();
    coreJournalHeadHash = coreStatus.headHash;
    journalBytes = fs.statSync(journalPath).size;
    if ((coreStatus.counts.completed || 0) !== completed) errors += 1;
  } finally {
    core.close();
  }

  const elapsedMs = Math.max(0.001, performance.now() - started);
  const sorted = [...latencies].sort((a, b) => a - b);
  const memoryAfter = process.memoryUsage();
  fs.rmSync(tempDir, { recursive: true, force: true });
  const proofDigest = sha256(canonicalJson({
    count, completed, errors, finalSequence: count,
    finalStateHash: stateHash, finalChainHash: previousHash
  }));
  return Object.freeze({
    schema: 'heavenzfire.dots.logical-10k-proof.v1',
    scope: 'single_process_single_logical_worker_using_dots_core',
    liveAgents: false,
    externalInference: false,
    count, completed, errors,
    elapsedMs: Number(elapsedMs.toFixed(3)),
    throughputPerSecond: Number((completed / (elapsedMs / 1000)).toFixed(2)),
    latencyMs: {
      p50: Number(percentile(sorted, 0.50).toFixed(6)),
      p95: Number(percentile(sorted, 0.95).toFixed(6)),
      p99: Number(percentile(sorted, 0.99).toFixed(6))
    },
    memoryBytes: {
      heapUsedBefore: memoryBefore.heapUsed,
      heapUsedAfter: memoryAfter.heapUsed,
      heapUsedDelta: memoryAfter.heapUsed - memoryBefore.heapUsed,
      rssBefore: memoryBefore.rss,
      rssAfter: memoryAfter.rss,
      rssDelta: memoryAfter.rss - memoryBefore.rss
    },
    temporaryJournalBytes: journalBytes,
    dotsCoreJournalHeadHash: coreJournalHeadHash,
    finalChainHash: previousHash,
    deterministicStateHash: stateHash,
    proofDigest
  });
}

function ledgerPayload(record) {
  return {
    sequence: record.sequence, timestamp: record.timestamp, workerId: record.workerId,
    model: record.model, phase: record.phase, taskId: record.taskId,
    promptHash: record.promptHash, promptLength: record.promptLength,
    responseHash: record.responseHash, responseLength: record.responseLength,
    latencyMs: record.latencyMs, previousHash: record.previousHash
  };
}

function auditInferenceLedger(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('ledger_path_required');
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('inference ledger path must be a regular file');
  if (stat.size > MAX_LEDGER_BYTES) throw new Error('inference ledger size limit exceeded');
  const raw = fs.readFileSync(filePath, 'utf8');
  if (raw && !raw.endsWith('\n')) throw new Error('inference ledger has a torn tail');
  const lines = raw ? raw.slice(0, -1).split('\n') : [];
  let previousHash = ZERO_HASH;
  const brains = Object.create(null);
  const unknownTokenRecords = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let record;
    try { record = JSON.parse(line); } catch { throw new Error('inference ledger contains malformed JSON'); }
    if (JSON.stringify(record) !== line ||
        Object.keys(record).length !== LEDGER_FIELDS.length ||
        LEDGER_FIELDS.some(field => !Object.prototype.hasOwnProperty.call(record, field)) ||
        record.sequence !== index + 1 ||
        typeof record.model !== 'string' || !record.model.trim() ||
        typeof record.timestamp !== 'string' || typeof record.workerId !== 'string' ||
        typeof record.phase !== 'string' || typeof record.taskId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(record.promptHash) ||
        !Number.isSafeInteger(record.promptLength) || record.promptLength < 0 ||
        !/^[a-f0-9]{64}$/.test(record.responseHash) ||
        !Number.isSafeInteger(record.responseLength) || record.responseLength < 0 ||
        (record.latencyMs !== null && (!Number.isSafeInteger(record.latencyMs) || record.latencyMs < 0)) ||
        record.previousHash !== previousHash ||
        !/^[a-f0-9]{64}$/.test(record.hash) ||
        sha256(JSON.stringify(ledgerPayload(record))) !== record.hash) {
      throw new Error('inference ledger integrity failure at sequence ' + (index + 1));
    }
    previousHash = record.hash;
    brains[record.model] = (brains[record.model] || 0) + 1;
    unknownTokenRecords.push({
      sequence: record.sequence, brain: record.model, taskId: record.taskId,
      status: 'UNKNOWN_NOT_RECORDED'
    });
  }

  return Object.freeze({
    schema: 'heavenzfire.dots.inference-ledger-audit.v1',
    recordCount: lines.length,
    hashChainValid: true,
    headHash: previousHash,
    countsByBrain: Object.fromEntries(Object.entries(brains).sort(([a], [b]) => a.localeCompare(b))),
    tokenAccounting: {
      status: lines.length ? 'UNKNOWN_NOT_RECORDED' : 'NO_RECORDS',
      unknownTokenRecords: unknownTokenRecords.length,
      flagged: unknownTokenRecords
    }
  });
}


function auditLegacyRuntimeLedger(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('legacy_ledger_path_required');
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('legacy inference ledger path must be a regular file');
  if (stat.size > MAX_LEDGER_BYTES) throw new Error('legacy inference ledger size limit exceeded');
  const raw = fs.readFileSync(filePath, 'utf8');
  if (raw && !raw.endsWith('\n')) throw new Error('legacy inference ledger has a torn tail');
  const lines = raw ? raw.slice(0, -1).split('\n') : [];
  const brains = Object.create(null);
  const flagged = [];
  let knownTokenTotal = 0;
  let receiptHashRecords = 0;
  for (let i = 0; i < lines.length; i += 1) {
    let record;
    try { record = JSON.parse(lines[i]); } catch { throw new Error('legacy inference ledger contains malformed JSON'); }
    if (JSON.stringify(record) !== lines[i] || typeof record.model !== 'string' || !record.model.trim()) {
      throw new Error('legacy inference ledger record invalid at line ' + (i + 1));
    }
    brains[record.model] = (brains[record.model] || 0) + 1;
    if (record.receiptHash !== undefined && !/^[a-f0-9]{64}$/.test(record.receiptHash)) throw new Error('legacy inference ledger receipt hash invalid at line ' + (i + 1));
    if (typeof record.receiptHash === 'string') receiptHashRecords += 1;
    if (Number.isSafeInteger(record.tokens) && record.tokens >= 0) knownTokenTotal += record.tokens;
    else flagged.push({ line: i + 1, brain: record.model, status: 'UNKNOWN_NOT_RECORDED' });
  }
  return Object.freeze({
    schema: 'heavenzfire.spirit-runtime.legacy-inference-ledger-audit.v1',
    recordCount: lines.length,
    hashChainStatus: 'NOT_PRESENT_IN_LEGACY_SCHEMA',
    receiptHashRecords,
    countsByBrain: Object.fromEntries(Object.entries(brains).sort(([a], [b]) => a.localeCompare(b))),
    tokenAccounting: {
      status: flagged.length ? 'PARTIAL_OR_UNKNOWN' : 'RECORDED',
      knownTokenTotal,
      unknownTokenRecords: flagged.length,
      flagged
    }
  });
}

function createSyntheticLedger(filePath) {
  const ledger = createDotsInferenceLedger({ filePath, now: () => 1798520000000 });
  const rows = [['gpt-6','reasoning'],['gemini','review'],['muse','orchestration'],['gpt-6','implementation']];
  for (let i = 0; i < rows.length; i += 1) {
    ledger.append({
      workerId: 'proof-worker', model: rows[i][0], phase: rows[i][1],
      taskId: 'synthetic-inference-' + (i + 1),
      prompt: 'synthetic prompt ' + (i + 1),
      response: 'synthetic response ' + (i + 1),
      latencyMs: i + 1
    });
  }
  return ledger.getCheckpoint();
}

function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const ledgerIndex = args.indexOf('--ledger');
  const outputPath = outIndex >= 0 ? args[outIndex + 1] : null;
  let tempDir = null;
  try {
    let ledgerPath = ledgerIndex >= 0 ? args[ledgerIndex + 1] : null;
    let ledgerSource = 'provided_file';
    if (!ledgerPath) {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dots-10k-ledger-'));
      ledgerPath = path.join(tempDir, 'synthetic-inference-ledger.jsonl');
      createSyntheticLedger(ledgerPath);
      ledgerSource = 'synthetic_fixture';
    }
    const legacyLedgerPath = path.join(__dirname, '..', 'SpiritRuntime', 'inference-ledger.jsonl');
    const report = {
      proof: runLogicalDotsProof({ count: 10000 }),
      inferenceLedgerAudit: { ...auditInferenceLedger(ledgerPath), source: ledgerSource },
      legacyRuntimeLedgerAudit: { ...auditLegacyRuntimeLedger(legacyLedgerPath), source: 'repository_file' }
    };
    const encoded = JSON.stringify(report, null, 2) + '\n';
    if (outputPath) fs.writeFileSync(outputPath, encoded, { flag: 'w', mode: 0o600 });
    process.stdout.write(encoded);
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
if (require.main === module) main();
module.exports = { runLogicalDotsProof, auditInferenceLedger, auditLegacyRuntimeLedger, createSyntheticLedger };
