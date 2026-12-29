'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const { createTaskLedger } = require('./task-ledger.cjs');
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
const sha256 = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex');
function seededRandom(seed) {
  let state = (Number(seed) >>> 0) || 0x6d2b79f5;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 0x100000000; };
}
function createReplayContext({ seed = 1, epochMs = 0, tickMs = 1 } = {}) {
  let tick = 0;
  return Object.freeze({ random: seededRandom(seed), now: () => epochMs + tick++ * tickMs, date: () => new Date(epochMs + tick++ * tickMs).toISOString() });
}
function orderedEvents(events) {
  if (!Array.isArray(events)) throw new TypeError('replay_events_required');
  const rows = events.slice().sort((a, b) => a.sequence - b.sequence || String(a.id || '').localeCompare(String(b.id || '')));
  let expected = rows.length ? rows[0].sequence : 1;
  for (const row of rows) {
    if (!row || !Number.isSafeInteger(row.sequence) || row.sequence !== expected++) throw new Error('replay_sequence_invalid');
    if (typeof row.type !== 'string' || !row.type) throw new Error('replay_event_type_invalid');
  }
  return rows;
}
const stateHash = state => sha256(state);
function replay({ snapshot = null, events = [], reducer, seed = 1, epochMs = 0, tickMs = 1 } = {}) {
  if (typeof reducer !== 'function') throw new TypeError('replay_reducer_required');
  const initial = snapshot && Object.prototype.hasOwnProperty.call(snapshot, 'state') ? snapshot.state : {};
  const startSequence = snapshot?.sequence || 0;
  const rows = orderedEvents(events).filter(e => e.sequence > startSequence);
  let state = structuredClone(initial);
  const context = createReplayContext({ seed, epochMs, tickMs });
  for (const event of rows) state = reducer(state, structuredClone(event), context);
  return Object.freeze({ state, stateHash: stateHash(state), lastSequence: rows.length ? rows[rows.length - 1].sequence : startSequence, replayed: rows.length });
}
function createReplayQuarantine({ auditLedger = null, actor = 'replay-engine', filePath } = {}) {
  const ledger = createTaskLedger({
    filePath: filePath || path.join(__dirname, 'data', 'replay-quarantine.jsonl')
  });
  const quarantined = new Map();
  for (const record of ledger.load()) {
    if (record.state !== 'quarantined' || typeof record.id !== 'string' || !record.id) {
      throw new Error('quarantine_wal_record_invalid');
    }
    quarantined.set(record.id, Object.freeze(record));
  }
  function quarantine({ id, reason, expectedHash = null, actualHash = null, metadata = {} }) {
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('quarantine_id_required');
    if (typeof reason !== 'string' || !reason.trim()) throw new TypeError('quarantine_reason_required');
    const existing = quarantined.get(id);
    if (existing) return Object.freeze({ ...existing, duplicate: true });
    const record = Object.freeze({
      id, state: 'quarantined', reason, expectedHash, actualHash,
      metadata: structuredClone(metadata), quarantinedAt: new Date().toISOString()
    });
    // TaskLedger is append-only JSONL, uses an exclusive inter-process lock,
    // fsyncs each append, and repairs only a torn final line on recovery.
    ledger.save(record);
    quarantined.set(id, record);
    if (auditLedger) auditLedger.append({
      actor, action: 'replay.divergence.quarantined',
      payload: { id, reason, expectedHash, actualHash, metadata }
    });
    return record;
  }
  function verifyAndQuarantine({ id, expectedHash, actualHash, reason = 'state_hash_divergence', metadata = {} }) {
    if (expectedHash === actualHash) return Object.freeze({ matched: true, quarantined: false, expectedHash, actualHash });
    return Object.freeze({ matched: false, quarantined: true, record: quarantine({ id, reason, expectedHash, actualHash, metadata }) });
  }
  return Object.freeze({
    verifyAndQuarantine, quarantine,
    isQuarantined: id => quarantined.has(id),
    get: id => quarantined.get(id) || null,
    list: () => [...quarantined.values()],
    size: () => quarantined.size,
    filePath: ledger.filePath
  });
}
function replayFromDurableState({ snapshot, walEvents, reducer, expectedHash, id, quarantine, ...options }) {
  if (!snapshot || !Number.isSafeInteger(snapshot.sequence) || !Object.prototype.hasOwnProperty.call(snapshot, 'state')) throw new Error('replay_snapshot_invalid');
  const result = replay({ snapshot, events: walEvents, reducer, ...options });
  const verdict = quarantine.verifyAndQuarantine({ id, expectedHash, actualHash: result.stateHash, metadata: { lastSequence: result.lastSequence, replayed: result.replayed } });
  return Object.freeze({ ...result, verdict });
}
module.exports = { canonical, sha256, stateHash, seededRandom, createReplayContext, orderedEvents, replay, createReplayQuarantine, replayFromDurableState };
