'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_LEDGER_BYTES = 8 * 1024 * 1024;

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function createDotsInferenceLedger(options = {}) {
  const filePath = options.filePath;
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('inference ledger filePath is required');
  }
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  if (!fs.existsSync(resolved)) fs.closeSync(fs.openSync(resolved, 'wx', 0o600));
  if (fs.statSync(resolved).isSymbolicLink() || !fs.statSync(resolved).isFile()) {
    throw new Error('inference ledger path must be a regular file');
  }

  let sequence = 0;
  let previousHash = '0'.repeat(64);
  const raw = fs.readFileSync(resolved, 'utf8');
  if (raw && !raw.endsWith('\n')) throw new Error('inference ledger has a torn tail');
  for (const line of raw ? raw.trimEnd().split('\n') : []) {
    let record;
    try { record = JSON.parse(line); } catch { throw new Error('inference ledger contains malformed JSON'); }
    if (record.sequence !== sequence + 1 || record.previousHash !== previousHash ||
        typeof record.hash !== 'string' || record.hash !== sha256(JSON.stringify({
          sequence: record.sequence,
          timestamp: record.timestamp,
          workerId: record.workerId,
          model: record.model,
          phase: record.phase,
          taskId: record.taskId,
          promptHash: record.promptHash,
          promptLength: record.promptLength,
          responseHash: record.responseHash,
          responseLength: record.responseLength,
          latencyMs: record.latencyMs,
          previousHash: record.previousHash
        }))) {
      throw new Error('inference ledger integrity failure');
    }
    sequence = record.sequence;
    previousHash = record.hash;
  }

  function append(input) {
    if (!input || typeof input.workerId !== 'string' || typeof input.model !== 'string' ||
        typeof input.phase !== 'string' || typeof input.taskId !== 'string') {
      throw new Error('inference ledger record is incomplete');
    }
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(input.workerId)) throw new Error('invalid inference worker id');
    const timestamp = typeof input.timestamp === 'string'
      ? input.timestamp
      : new Date(typeof options.now === 'function' ? options.now() : Date.now()).toISOString();
    const record = {
      sequence: sequence + 1,
      timestamp,
      workerId: input.workerId,
      model: input.model,
      phase: input.phase,
      taskId: input.taskId,
      promptHash: sha256(input.prompt || ''),
      promptLength: Buffer.byteLength(String(input.prompt || ''), 'utf8'),
      responseHash: sha256(input.response || ''),
      responseLength: Buffer.byteLength(String(input.response || ''), 'utf8'),
      latencyMs: Number.isFinite(input.latencyMs) ? Math.max(0, Math.round(input.latencyMs)) : null,
      previousHash
    };
    record.hash = sha256(JSON.stringify({
      sequence: record.sequence,
      timestamp: record.timestamp,
      workerId: record.workerId,
      model: record.model,
      phase: record.phase,
      taskId: record.taskId,
      promptHash: record.promptHash,
      promptLength: record.promptLength,
      responseHash: record.responseHash,
      responseLength: record.responseLength,
      latencyMs: record.latencyMs,
      previousHash: record.previousHash
    }));
    const line = JSON.stringify(record) + '\n';
    if (Buffer.byteLength(line) > 64 * 1024) throw new Error('inference ledger record too large');
    const size = fs.statSync(resolved).size + Buffer.byteLength(line);
    if (size > MAX_LEDGER_BYTES) throw new Error('inference ledger size limit exceeded');
    const fd = fs.openSync(resolved, 'a', 0o600);
    try {
      fs.writeSync(fd, line);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    sequence = record.sequence;
    previousHash = record.hash;
    return record;
  }

  return Object.freeze({ append, filePath: resolved });
}

module.exports = { createDotsInferenceLedger };
