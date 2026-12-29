import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEvidence, syncEvidence } from './supabase-ledger-sync.mjs';

const hash = 'a'.repeat(64);
const owner = '00000000-0000-4000-8000-000000000001';
const input = {
  schema: 'heavenzfire.owned-floor-evidence.v1',
  job: { localJobId: 'zdh-run-1', idempotencyKey: 'zdh-run-1', sourceSha: 'b'.repeat(40), createdAt: '2026-12-28T00:00:00Z', state: 'succeeded', executionMode: 'hybrid' },
  receipts: [{ sequence: 1, provider: 'ollama-local-openai-compatible', model: 'qwen2.5:0.5b', evidenceClass: 'actual', status: 'succeeded', providerRequestId: 'req-1', startedAt: '2026-12-28T00:00:01Z', completedAt: '2026-12-28T00:00:02Z', durationMs: 1000, outputBytes: 5, responseSha256: hash, receiptSha256: 'c'.repeat(64) }],
};

test('normalizes stable job and receipt identities without storing prompts or responses', () => {
  const n = normalizeEvidence(input, owner);
  assert.match(n.jobRow.id, /^[0-9a-f-]{36}$/);
  assert.equal(n.receiptRows.length, 1);
  assert.equal(n.receiptRows[0].provider_request_id, 'req-1');
  assert.equal('prompt' in n.receiptRows[0], false);
  assert.equal('response' in n.receiptRows[0], false);
});

test('actual receipts require provider request evidence', () => {
  const bad = structuredClone(input);
  delete bad.receipts[0].providerRequestId;
  assert.throws(() => normalizeEvidence(bad, owner), /actual_provider_request_id_required/);
});

test('simulated receipts remain explicitly non-actual', () => {
  const sim = structuredClone(input);
  sim.receipts[0].evidenceClass = 'simulated';
  delete sim.receipts[0].providerRequestId;
  assert.equal(normalizeEvidence(sim, owner).receiptRows[0].evidence_class, 'simulated');
});

test('sync writes then verifies receipt count and hash readback', async () => {
  const calls = [];
  const fetchMock = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('hf_jobs?id=')) return new Response(JSON.stringify([{ id: url.match(/id=eq\.([^&]+)/)[1], state: 'succeeded', source_sha: 'b'.repeat(40) }]), { status: 200 });
    if (url.includes('hf_inference_receipts?job_id=')) return new Response(JSON.stringify([{ inference_sequence: 1, receipt_sha256: 'c'.repeat(64), evidence_class: 'actual', status: 'succeeded' }]), { status: 200 });
    return new Response(null, { status: 201 });
  };
  const result = await syncEvidence(input, { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test-only', SUPABASE_OWNER_ID: owner }, fetchMock);
  assert.equal(result.written, 1);
  assert.equal(result.readBack, 1);
  assert.equal(result.actualReceipts, 1);
  assert.equal(calls.length, 4);
  assert.match(calls[0].init.headers.prefer, /resolution=ignore-duplicates/);
});

test('sync refuses a mismatched readback hash', async () => {
  const fetchMock = async url => url.includes('hf_jobs?id=')
    ? new Response(JSON.stringify([{ id: url.match(/id=eq\.([^&]+)/)[1], source_sha: 'b'.repeat(40) }]), { status: 200 })
    : url.includes('hf_inference_receipts?job_id=')
      ? new Response(JSON.stringify([{ inference_sequence: 1, receipt_sha256: 'd'.repeat(64) }]), { status: 200 })
      : new Response(null, { status: 201 });
  await assert.rejects(() => syncEvidence(input, { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test-only', SUPABASE_OWNER_ID: owner }, fetchMock), /ledger_readback_hash_mismatch/);
});

test('sync rejects insecure Supabase URLs and malformed owner identifiers', async () => {
  await assert.rejects(() => syncEvidence(input, { SUPABASE_URL: 'http://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test-only', SUPABASE_OWNER_ID: owner }), /supabase_url_must_be_https/);
  await assert.rejects(() => syncEvidence(input, { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test-only', SUPABASE_OWNER_ID: 'not-a-uuid' }), /owner_id_invalid/);
});
