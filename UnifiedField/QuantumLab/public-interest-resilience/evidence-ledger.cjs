'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeEvent } = require('./resilience-core.cjs');
const GENESIS = '0'.repeat(64);
function canonical(value) { return JSON.stringify(value); }
function hashEntry(entry) { return crypto.createHash('sha256').update(canonical(entry)).digest('hex'); }
function readEntries(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw.trim()) return [];
  return raw.split(/\r?\n/).filter(Boolean).map((line, i) => {
    try { return JSON.parse(line); } catch { throw new Error('invalid_jsonl_line:' + (i + 1)); }
  });
}
function verifyLedger(filePath) {
  const entries = readEntries(filePath);
  let previousHash = GENESIS;
  const seen = new Set();
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];
    if (!item || item.schemaVersion !== 1 || !item.record || typeof item.hash !== 'string') return {valid:false,entries:entries.length,failedAt:i,reason:'invalid_entry_shape'};
    if (seen.has(item.record.eventId)) return {valid:false,entries:entries.length,failedAt:i,reason:'duplicate_event_id'};
    if (item.previousHash !== previousHash) return {valid:false,entries:entries.length,failedAt:i,reason:'previous_hash_mismatch'};
    const body = {schemaVersion:item.schemaVersion,sequence:item.sequence,previousHash:item.previousHash,record:item.record};
    if (hashEntry(body) !== item.hash) return {valid:false,entries:entries.length,failedAt:i,reason:'entry_hash_mismatch'};
    seen.add(item.record.eventId);
    previousHash = item.hash;
  }
  return {valid:true,entries:entries.length,headHash:previousHash,reason:'ok'};
}
function appendEvent(filePath, input) {
  const record = normalizeEvent(input);
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, {recursive:true});
  const current = verifyLedger(filePath);
  if (!current.valid) throw new Error('ledger_integrity_failure:' + current.reason);
  const entries = readEntries(filePath);
  if (entries.some(x => x.record && x.record.eventId === record.eventId)) throw new Error('duplicate_event_id');
  const body = {schemaVersion:1,sequence:entries.length + 1,previousHash:current.headHash || GENESIS,record};
  const entry = {...body,hash:hashEntry(body)};
  fs.appendFileSync(filePath, canonical(entry) + '\n', {encoding:'utf8',flag:'a'});
  return {sequence:entry.sequence,eventId:record.eventId,hash:entry.hash,verified:verifyLedger(filePath).valid};
}
module.exports = { appendEvent, verifyLedger, GENESIS };
