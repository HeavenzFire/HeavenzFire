import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateInvoices, toCents, extractWithOllama, runDemo } from '../src/demo.mjs';

const fixture = JSON.parse(await fs.readFile(new URL('../fixtures/extracted.json', import.meta.url), 'utf8'));

test('money conversion uses integer cents and rejects malformed amounts', () => {
  assert.equal(toCents('1200.00'), 120000);
  assert.equal(toCents('70.13'), 7013);
  assert.throws(() => toCents('-1.00'));
  assert.throws(() => toCents('1.001'));
});

test('synthetic invoices identify one duplicate key and one $17 discrepancy', () => {
  const result = validateInvoices(fixture);
  assert.deepEqual(result.counts, {
    records: 4, unique_invoice_keys: 3, duplicate_groups: 1, duplicate_records: 2,
    arithmetic_pass_records: 3, arithmetic_exception_records: 1,
    unknown_records: 0, verified_records: 1, blocked_records: 3
  });
  const mismatch = result.rows.find((row) => row.invoice_number === 'CC-1050');
  assert.equal(mismatch.expected_total_cents, 43300);
  assert.equal(mismatch.declared_total_cents, 45000);
  assert.equal(mismatch.difference_cents, 1700);
  assert.equal(mismatch.gate, -1);
  assert.equal(result.human_approval, 'PENDING');
  assert.equal(result.harness_network_policy, 'LOOPBACK_ONLY');
  assert.equal(result.host_wide_external_transmission, 'NOT_MEASURED');
});

test('duplicate group marks every member blocked, even when arithmetic reconciles', () => {
  const result = validateInvoices(fixture);
  const duplicateRows = result.rows.filter((row) => row.invoice_number === 'CC-1049');
  assert.equal(duplicateRows.length, 2);
  assert.ok(duplicateRows.every((row) => row.duplicate && row.gate === -1));
  assert.ok(duplicateRows.every((row) => row.arithmetic_pass === true));
});

test('incomplete extraction remains unknown rather than being guessed', () => {
  const result = validateInvoices([{ source: 'missing.txt', vendor: 'Test', invoice_number: 'T-1' }]);
  assert.equal(result.counts.unknown_records, 1);
  assert.equal(result.rows[0].gate, 0);
  assert.ok(result.rows[0].reasons.includes('tax'));
});

test('non-USD currency is unknown and not silently normalized', () => {
  const result = validateInvoices([{ ...fixture[0], currency: 'CAD' }]);
  assert.equal(result.rows[0].gate, 0);
  assert.ok(result.rows[0].reasons.includes('unsupported_currency'));
});

test('Ollama extraction sends requests only to the fixed loopback endpoint', async () => {
  let seen;
  const fakeFetch = async (url, options) => {
    seen = { url: String(url), body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ response: JSON.stringify({ vendor: 'Fixture Vendor' }) }) };
  };
  const result = await extractWithOllama({ text: 'synthetic', model: 'local-test-model', fetchImpl: fakeFetch });
  assert.equal(seen.url, 'http://127.0.0.1:11434/api/generate');
  assert.equal(seen.body.stream, false);
  assert.equal(seen.body.options.temperature, 0);
  assert.equal(result.vendor, 'Fixture Vendor');
});

test('malformed local model JSON fails closed', async () => {
  const fakeFetch = async () => ({ ok: true, json: async () => ({ response: '{not json' }) });
  await assert.rejects(() => extractWithOllama({ text: 'synthetic', model: 'local-test-model', fetchImpl: fakeFetch }), /malformed JSON/);
});

test('fixture demo labels itself as no-model fixture mode and writes report', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-cpa-demo-'));
  const reportPath = path.join(dir, 'result.json');
  try {
    const result = await runDemo({ fixtureOnly: true, reportPath });
    assert.equal(result.mode, 'FIXTURE_EXTRACTION_NO_MODEL_INFERENCE');
    assert.equal(result.counts.records, 4);
    const saved = JSON.parse(await fs.readFile(reportPath, 'utf8'));
    assert.equal(saved.counts.duplicate_groups, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('live inference requires an explicit model; no implicit cloud fallback', async () => {
  await assert.rejects(() => runDemo({ fixtureOnly: false }), /Use --model MODEL_NAME/);
});
