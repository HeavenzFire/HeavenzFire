'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_LEDGER_BYTES = 8 * 1024 * 1024;
const MAX_RECORD_BYTES = 64 * 1024;
const ZERO_HASH = '0'.repeat(64);
const RECORD_FIELDS = [
  'sequence', 'timestamp', 'workerId', 'model', 'phase', 'taskId',
  'promptHash', 'promptLength', 'responseHash', 'responseLength',
  'latencyMs', 'previousHash', 'hash'
];

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function recordPayload(record) {
  return {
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
  };
}

function isHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function isBoundedText(value, maxLength) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength && !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function isCanonicalTimestamp(value) {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function validateRecord(record, expectedSequence, previousHash) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).length !== RECORD_FIELDS.length ||
      RECORD_FIELDS.some(field => !Object.prototype.hasOwnProperty.call(record, field)) ||
      record.sequence !== expectedSequence ||
      !isCanonicalTimestamp(record.timestamp) ||
      typeof record.workerId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(record.workerId) ||
      !isBoundedText(record.model, 128) ||
      !['initial', 'refinement'].includes(record.phase) ||
      !isBoundedText(record.taskId, 128) ||
      !isHash(record.promptHash) ||
      !Number.isSafeInteger(record.promptLength) || record.promptLength < 0 ||
      !isHash(record.responseHash) ||
      !Number.isSafeInteger(record.responseLength) || record.responseLength < 0 ||
      (record.latencyMs !== null && (!Number.isSafeInteger(record.latencyMs) || record.latencyMs < 0)) ||
      record.previousHash !== previousHash ||
      !isHash(record.hash) ||
      record.hash !== sha256(JSON.stringify(recordPayload(record)))) {
    throw new Error('inference ledger integrity failure');
  }
}

function validateCheckpoint(checkpoint) {
  if (!checkpoint || typeof checkpoint !== 'object' || Array.isArray(checkpoint) ||
      !Number.isSafeInteger(checkpoint.sequence) || checkpoint.sequence < 0 ||
      !isHash(checkpoint.headHash) ||
      Object.keys(checkpoint).some(key => key !== 'sequence' && key !== 'headHash')) {
    throw new Error('inference ledger checkpoint is invalid');
  }
}

function readLedger(filePath, checkpoint) {
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('inference ledger path must be a regular file');
  }
  if (stat.size > MAX_LEDGER_BYTES) throw new Error('inference ledger size limit exceeded');

  const bytes = fs.readFileSync(filePath);
  const finalStat = fs.lstatSync(filePath);
  if (!finalStat.isFile() || finalStat.dev !== stat.dev || finalStat.ino !== stat.ino) {
    throw new Error('inference ledger changed while it was being read');
  }
  if (bytes.length > MAX_LEDGER_BYTES) throw new Error('inference ledger size limit exceeded');
  const raw = bytes.toString('utf8');
  if (!Buffer.from(raw, 'utf8').equals(bytes)) throw new Error('inference ledger contains invalid UTF-8');
  if (raw && !raw.endsWith('\n')) throw new Error('inference ledger has a torn tail');

  let sequence = 0;
  let previousHash = ZERO_HASH;
  if (checkpoint && checkpoint.sequence === 0 && checkpoint.headHash !== ZERO_HASH) {
    throw new Error('inference ledger checkpoint mismatch');
  }

  const lines = raw ? raw.slice(0, -1).split('\n') : [];
  for (const line of lines) {
    if (!line) throw new Error('inference ledger contains malformed JSON');
    let record;
    try { record = JSON.parse(line); } catch { throw new Error('inference ledger contains malformed JSON'); }
    if (JSON.stringify(record) !== line) throw new Error('inference ledger contains non-canonical JSON');
    validateRecord(record, sequence + 1, previousHash);
    sequence = record.sequence;
    previousHash = record.hash;
    if (checkpoint && sequence === checkpoint.sequence && previousHash !== checkpoint.headHash) {
      throw new Error('inference ledger checkpoint mismatch');
    }
  }

  if (checkpoint && sequence < checkpoint.sequence) {
    throw new Error('inference ledger checkpoint is ahead of the ledger');
  }
  return { sequence, previousHash, size: bytes.length, device: stat.dev, inode: stat.ino };
}

function createDotsInferenceLedger(options = {}) {
  const filePath = options.filePath;
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('inference ledger filePath is required');
  }
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  if (!fs.existsSync(resolved)) fs.closeSync(fs.openSync(resolved, 'wx', 0o600));
  const stat = fs.lstatSync(resolved);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('inference ledger path must be a regular file');
  }

  const checkpoint = options.checkpoint;
  if (checkpoint !== undefined) {
    validateCheckpoint(checkpoint);
  }
  const trustedCheckpoint = checkpoint === undefined
    ? undefined
    : Object.freeze({ sequence: checkpoint.sequence, headHash: checkpoint.headHash });
  let { sequence, previousHash, size, device, inode } = readLedger(resolved, trustedCheckpoint);

  function append(input) {
    if (!input || typeof input.workerId !== 'string' || !isBoundedText(input.model, 128) ||
        !['initial', 'refinement'].includes(input.phase) || !isBoundedText(input.taskId, 128)) {
      throw new Error('inference ledger record is incomplete');
    }
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(input.workerId)) throw new Error('invalid inference worker id');

    const diskState = readLedger(resolved, trustedCheckpoint);
    if (diskState.sequence !== sequence || diskState.previousHash !== previousHash || diskState.size !== size ||
        diskState.device !== device || diskState.inode !== inode) {
      throw new Error('inference ledger changed since it was opened');
    }

    const timestamp = input.timestamp === undefined
      ? new Date(typeof options.now === 'function' ? options.now() : Date.now()).toISOString()
      : input.timestamp;
    if (!isCanonicalTimestamp(timestamp)) throw new Error('inference ledger timestamp is invalid');
    const prompt = String(input.prompt || '');
    const response = String(input.response || '');
    const roundedLatency = Number.isFinite(input.latencyMs) ? Math.round(input.latencyMs) : null;
    const record = {
      sequence: sequence + 1,
      timestamp,
      workerId: input.workerId,
      model: input.model,
      phase: input.phase,
      taskId: input.taskId,
      promptHash: sha256(prompt),
      promptLength: Buffer.byteLength(prompt, 'utf8'),
      responseHash: sha256(response),
      responseLength: Buffer.byteLength(response, 'utf8'),
      latencyMs: Number.isSafeInteger(roundedLatency)
        ? Math.max(0, roundedLatency)
        : null,
      previousHash
    };
    record.hash = sha256(JSON.stringify(recordPayload(record)));
    const line = Buffer.from(JSON.stringify(record) + '\n', 'utf8');
    if (line.length > MAX_RECORD_BYTES) throw new Error('inference ledger record too large');
    if (size + line.length > MAX_LEDGER_BYTES) throw new Error('inference ledger size limit exceeded');

    const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0);
    const fd = fs.openSync(resolved, flags, 0o600);
    try {
      const openedStat = fs.fstatSync(fd);
      if (!openedStat.isFile() || openedStat.dev !== device || openedStat.ino !== inode || openedStat.size !== size) {
        throw new Error('inference ledger changed since it was opened');
      }
      let offset = 0;
      while (offset < line.length) offset += fs.writeSync(fd, line, offset, line.length - offset);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    sequence = record.sequence;
    previousHash = record.hash;
    size += line.length;
    return record;
  }

  function getCheckpoint() {
    return Object.freeze({ sequence, headHash: previousHash });
  }

  return Object.freeze({ append, getCheckpoint, filePath: resolved });
}

module.exports = { createDotsInferenceLedger };
