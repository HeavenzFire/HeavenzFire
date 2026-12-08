'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REQUIRED_KEYS = ['sequence', 'timestamp', 'type', 'taskHash', 'lane', 'algorithm', 'previousHash', 'hash'];
const SORTED_KEYS = REQUIRED_KEYS.slice().sort();
function canonical(entry) {
  return JSON.stringify({
    sequence: entry.sequence,
    timestamp: entry.timestamp,
    type: entry.type,
    taskHash: entry.taskHash,
    lane: entry.lane,
    algorithm: entry.algorithm,
    previousHash: entry.previousHash
  });
}
function digest(entry) {
  return crypto.createHash('sha256').update(canonical(entry)).digest('hex');
}
function validEntryShape(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const keys = Object.keys(entry).sort();
  if (keys.length !== SORTED_KEYS.length || keys.some((key, index) => key !== SORTED_KEYS[index])) return false;
  return Number.isSafeInteger(entry.sequence) && entry.sequence > 0 &&
    typeof entry.timestamp === 'string' && !Number.isNaN(Date.parse(entry.timestamp)) &&
    ['route', 'inference'].includes(entry.type) &&
    /^[a-f0-9]{64}$/.test(entry.taskHash || '') &&
    /^lane-\d{2}$/.test(entry.lane || '') &&
    typeof entry.algorithm === 'string' && entry.algorithm.length > 0 && entry.algorithm.length <= 80 &&
    (entry.previousHash === null || /^[a-f0-9]{64}$/.test(entry.previousHash)) &&
    /^[a-f0-9]{64}$/.test(entry.hash || '');
}
function verifyAuditLedger(filePath) {
  if (!fs.existsSync(filePath)) return { valid: true, count: 0, lastHash: null };
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw) return { valid: true, count: 0, lastHash: null };
  const lines = raw.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  let previousHash = null;
  for (let index = 0; index < lines.length; index++) {
    let entry;
    try { entry = JSON.parse(lines[index]); }
    catch { return { valid: false, count: index, error: 'invalid_json_at_line_' + (index + 1), lastHash: previousHash }; }
    if (!validEntryShape(entry) || entry.sequence !== index + 1 ||
        entry.previousHash !== previousHash || entry.hash !== digest(entry)) {
      return { valid: false, count: index, error: 'integrity_mismatch_at_line_' + (index + 1), lastHash: previousHash };
    }
    previousHash = entry.hash;
  }
  return { valid: true, count: lines.length, lastHash: previousHash };
}
function createAuditLedger(filePath) {
  const resolved = path.resolve(filePath);
  function verify() { return verifyAuditLedger(resolved); }
  function append(event) {
    const state = verify();
    if (!state.valid) throw new Error('audit_ledger_integrity_failure:' + state.error);
    if (!event || !/^[a-f0-9]{64}$/.test(event.taskHash || '') ||
        typeof event.lane !== 'string' || !/^lane-\d{2}$/.test(event.lane) ||
        typeof event.algorithm !== 'string' || !event.algorithm.trim() || event.algorithm.length > 80 ||
        !['route', 'inference'].includes(event.type)) {
      throw new TypeError('invalid_audit_event');
    }
    const entry = {
      sequence: state.count + 1,
      timestamp: new Date().toISOString(),
      type: event.type,
      taskHash: event.taskHash,
      lane: event.lane,
      algorithm: event.algorithm,
      previousHash: state.lastHash
    };
    entry.hash = digest(entry);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.appendFileSync(resolved, JSON.stringify(entry) + '\n', { encoding: 'utf8', flag: 'a' });
    return entry;
  }
  return { append, verify, path: resolved };
}
module.exports = { createAuditLedger, verifyAuditLedger };
