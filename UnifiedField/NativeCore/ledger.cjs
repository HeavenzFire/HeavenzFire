'use strict';
const fs = require('node:fs');
const { canonicalJson, sha256, deepFreeze } = require('./canonical.cjs');
const ZERO_HASH = '0'.repeat(64);
function buildEvent(sequence, previousHash, event) {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new TypeError('sequence must be positive');
  if (typeof previousHash !== 'string' || !/^[a-f0-9]{64}$/.test(previousHash)) throw new TypeError('invalid previous hash');
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('event must be an object');
  const body = { sequence, previous_hash: previousHash, event: JSON.parse(canonicalJson(event)) };
  return deepFreeze({ ...body, event_hash: sha256(body) });
}
function verifyRecords(records) {
  if (!Array.isArray(records)) return { ok: false, count: 0, reason: 'records must be an array' };
  let previous = ZERO_HASH;
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    try {
      if (!record || record.sequence !== i + 1 || record.previous_hash !== previous) throw new Error('sequence or chain link mismatch');
      const expected = buildEvent(record.sequence, record.previous_hash, record.event);
      if (expected.event_hash !== record.event_hash || canonicalJson(expected) !== canonicalJson(record)) throw new Error('event hash mismatch');
      previous = record.event_hash;
    } catch (error) { return { ok: false, count: i, reason: error.message }; }
  }
  return { ok: true, count: records.length, head_hash: previous };
}
function appendMemory(records, event) {
  const state = verifyRecords(records);
  if (!state.ok) throw new Error('refusing append to invalid ledger: ' + state.reason);
  return deepFreeze([...records, buildEvent(records.length + 1, state.head_hash || ZERO_HASH, event)]);
}
function appendFile(filePath, event) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('filePath is required');
  let records = [];
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    records = raw.split('\n').filter(Boolean).map(line => JSON.parse(line));
  }
  const next = appendMemory(records, event);
  const fd = fs.openSync(filePath, 'a', 0o600);
  try { fs.writeSync(fd, JSON.stringify(next[next.length - 1]) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  return next[next.length - 1];
}
function readFile(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
}
module.exports = { ZERO_HASH, buildEvent, verifyRecords, appendMemory, appendFile, readFile };
