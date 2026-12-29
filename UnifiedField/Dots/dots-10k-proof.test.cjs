'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runLogicalDotsProof, auditInferenceLedger, auditLegacyRuntimeLedger, createSyntheticLedger } = require('./dots-10k-proof.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dots-10k-proof-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'ledger.jsonl');
}

test('10,000 logical Dots produce measured metrics and a stable state digest', () => {
  const first = runLogicalDotsProof({ count: 10000 });
  const second = runLogicalDotsProof({ count: 10000 });
  assert.equal(first.count, 10000);
  assert.equal(first.completed, 10000);
  assert.equal(first.errors, 0);
  assert.equal(first.scope, 'single_process_single_logical_worker_using_dots_core');
  assert.equal(first.liveAgents, false);
  assert.ok(first.throughputPerSecond > 0);
  assert.ok(first.latencyMs.p50 >= 0);
  assert.ok(first.latencyMs.p95 >= first.latencyMs.p50);
  assert.ok(first.latencyMs.p99 >= first.latencyMs.p95);
  assert.equal(first.deterministicStateHash, second.deterministicStateHash);
  assert.equal(first.proofDigest, second.proofDigest);
  assert.ok(Number.isFinite(first.memoryBytes.heapUsedDelta));
  assert.ok(Number.isFinite(first.memoryBytes.rssDelta));
});

test('proof refuses a count other than exactly 10,000', () => {
  assert.throws(() => runLogicalDotsProof({ count: 9999 }), /exactly_10000/);
});

test('inference ledger audit verifies the hash chain and counts by brain', t => {
  const filePath = fixture(t);
  createSyntheticLedger(filePath);
  const audit = auditInferenceLedger(filePath);
  assert.equal(audit.recordCount, 4);
  assert.equal(audit.hashChainValid, true);
  assert.deepEqual(audit.countsByBrain, { gemini: 1, 'gpt-6': 2, muse: 1 });
  assert.equal(audit.tokenAccounting.status, 'UNKNOWN_NOT_RECORDED');
  assert.equal(audit.tokenAccounting.unknownTokenRecords, 4);
  assert.ok(audit.tokenAccounting.flagged.every(row => row.status === 'UNKNOWN_NOT_RECORDED'));
});

test('inference ledger audit fails closed after tampering', t => {
  const filePath = fixture(t);
  createSyntheticLedger(filePath);
  const original = fs.readFileSync(filePath, 'utf8');
  fs.writeFileSync(filePath, original.replace('"phase":"reasoning"', '"phase":"tampered"'));
  assert.throws(() => auditInferenceLedger(filePath), /integrity failure/);
});

test('inference ledger audit rejects a torn tail', t => {
  const filePath = fixture(t);
  createSyntheticLedger(filePath);
  fs.writeFileSync(filePath, fs.readFileSync(filePath, 'utf8').trimEnd());
  assert.throws(() => auditInferenceLedger(filePath), /torn tail/);
});

test('legacy Spirit Runtime ledger counts brains and flags unknown tokens without inventing a chain', t => {
  const filePath = fixture(t);
  const rows = [
    { model: 'GPT-6', tokens: 'unknown', receiptHash: 'a'.repeat(64) },
    { model: 'Muse', tokens: 'unknown', receiptHash: 'b'.repeat(64) },
    { model: 'GPT-6', tokens: 'unknown', receiptHash: 'c'.repeat(64) }
  ];
  fs.writeFileSync(filePath, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const audit = auditLegacyRuntimeLedger(filePath);
  assert.equal(audit.recordCount, 3);
  assert.equal(audit.hashChainStatus, 'NOT_PRESENT_IN_LEGACY_SCHEMA');
  assert.deepEqual(audit.countsByBrain, { 'GPT-6': 2, Muse: 1 });
  assert.equal(audit.tokenAccounting.unknownTokenRecords, 3);
});
