'use strict';

const { createHash } = require('node:crypto');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function digest(value) { return createHash('sha256').update(canonical(value)).digest('hex'); }

function createSnapshot(state, sequence = 0) {
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new Error('invalid_snapshot_sequence');
  const payload = { format: 'heavenzfire.snapshot.v1', sequence, state };
  return { ...payload, sha256: digest(payload) };
}
function createWalEntry(sequence, event, previousHash) {
  if (!Number.isSafeInteger(sequence) || sequence < 1 || typeof previousHash !== 'string') throw new Error('invalid_wal_entry');
  const payload = { format: 'heavenzfire.wal.v1', sequence, event, previousHash };
  return { ...payload, sha256: digest(payload) };
}
function restoreFromSnapshotAndWal(snapshot, wal, applyEvent) {
  if (!snapshot || snapshot.format !== 'heavenzfire.snapshot.v1') throw new Error('invalid_snapshot_format');
  const { sha256, ...snapshotPayload } = snapshot;
  if (digest(snapshotPayload) !== sha256) throw new Error('snapshot_hash_mismatch');
  if (!Array.isArray(wal) || typeof applyEvent !== 'function') throw new Error('invalid_restore_inputs');
  let state = structuredClone(snapshot.state);
  let sequence = snapshot.sequence;
  let previousHash = sha256;
  for (const entry of wal) {
    const { sha256: entryHash, ...payload } = entry;
    if (payload.format !== 'heavenzfire.wal.v1' || payload.sequence !== sequence + 1) throw new Error('wal_sequence_mismatch');
    if (payload.previousHash !== previousHash) throw new Error('wal_chain_mismatch');
    if (digest(payload) !== entryHash) throw new Error('wal_hash_mismatch');
    state = applyEvent(state, structuredClone(payload.event));
    sequence = payload.sequence;
    previousHash = entryHash;
  }
  return { state, sequence, walHead: previousHash, bootHash: digest({ format: 'heavenzfire.boot.v1', sequence, state }) };
}

function evaluateBurnIn(samples, budget = {}) {
  const maxErrorRate = budget.maxErrorRate ?? 0.001;
  const minSamples = budget.minSamples ?? 1;
  const errors = samples.filter(x => x.ok !== true).length;
  const count = samples.length;
  const errorRate = count ? errors / count : 1;
  const passed = count >= minSamples && errorRate <= maxErrorRate;
  return Object.freeze({ count, errors, errorRate, maxErrorRate, minSamples, passed });
}
async function runBurnIn({ durationMs, intervalMs = 0, operation, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), budget = {}, rollback = async () => ({ performed: false }) }) {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || typeof operation !== 'function') throw new Error('invalid_burnin_config');
  const startedAt = now(), endsAt = startedAt + durationMs, samples = [];
  while (now() < endsAt) {
    const began = now();
    try { await operation(); samples.push({ ok: true, latencyMs: Math.max(0, now() - began) }); }
    catch { samples.push({ ok: false, latencyMs: Math.max(0, now() - began) }); }
    if (intervalMs > 0 && now() < endsAt) await sleep(intervalMs);
  }
  const result = evaluateBurnIn(samples, budget);
  const rollbackResult = result.passed ? { performed: false } : await rollback();
  return Object.freeze({ startedAt, endedAt: now(), durationMs: Math.max(0, now() - startedAt), ...result, rollback: rollbackResult, decision: result.passed ? 'GO' : 'NO_GO' });
}

function createGoNoGo({ coldBoot, burnIn, checklist }) {
  const required = ['snapshotVerified', 'walVerified', 'deterministicHash', 'rollbackReady', 'operatorApproval'];
  const checklistPass = required.every(key => checklist && checklist[key] === true);
  const coldPass = !!coldBoot && coldBoot.restored === true && typeof coldBoot.bootHash === 'string' && coldBoot.bootHash.length === 64;
  const burnPass = !!burnIn && burnIn.passed === true && burnIn.decision === 'GO';
  const gates = { coldBoot: coldPass, burnIn: burnPass, checklist: checklistPass };
  return Object.freeze({ decision: Object.values(gates).every(Boolean) ? 'GO' : 'NO_GO', gates, bootHash: coldPass ? coldBoot.bootHash : null, burnIn: burnPass ? { count: burnIn.count, errors: burnIn.errors, errorRate: burnIn.errorRate } : null });
}

module.exports = { canonical, digest, createSnapshot, createWalEntry, restoreFromSnapshotAndWal, evaluateBurnIn, runBurnIn, createGoNoGo };
