import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLedgerEvidence } from './prepare-ledger-evidence.mjs';

const report = {
  schema: 'heavenzfire.sixteen-role-run-report.v1', runId: 'zdh-run-12345678',
  startedAt: '2026-12-28T00:00:00Z', finishedAt: '2026-12-28T00:00:02Z',
  endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:0.5b',
  qualityGate: { passed: true },
  inferenceReceipts: [{
    receiptId: 'receipt-1', workerId: 'hf-role-architect', roleId: 'architect',
    provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b',
    evidenceClass: 'actual-local-provider', status: 'success', providerRequestId: 'ollama-req-1',
    startedAt: '2026-12-28T00:00:00Z', completedAt: '2026-12-28T00:00:01Z',
    durationMs: 1000, outputBytes: 5, responseSha256: 'a'.repeat(64),
  }],
};

test('prepares only normalized metadata and cryptographic receipt digest', () => {
  const out = prepareLedgerEvidence(report, 'b'.repeat(40));
  assert.equal(out.schema, 'heavenzfire.owned-floor-evidence.v1');
  assert.equal(out.job.sourceSha, 'b'.repeat(40));
  assert.equal(out.receipts[0].evidenceClass, 'actual');
  assert.equal(out.receipts[0].status, 'succeeded');
  assert.equal(out.receipts[0].providerRequestId, 'ollama-req-1');
  assert.match(out.receipts[0].receiptSha256, /^[a-f0-9]{64}$/);
  assert.equal('prompt' in out.receipts[0], false);
  assert.equal('response' in out.receipts[0], false);
});

test('actual provider success without provider request evidence is rejected', () => {
  const bad = structuredClone(report);
  delete bad.inferenceReceipts[0].providerRequestId;
  assert.throws(() => prepareLedgerEvidence(bad, 'b'.repeat(40)), /actual_provider_receipt_missing_request_id/);
});

test('simulated responses remain explicitly simulated', () => {
  const sim = structuredClone(report);
  sim.inferenceReceipts[0].evidenceClass = 'injected-simulation';
  delete sim.inferenceReceipts[0].providerRequestId;
  assert.equal(prepareLedgerEvidence(sim, 'b'.repeat(40)).receipts[0].evidenceClass, 'simulated');
});
