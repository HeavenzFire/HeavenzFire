'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migrationPath = path.join(__dirname, 'migrations', '20261229000100_hf_job_receipt_ledger.sql');
const sql = fs.readFileSync(migrationPath, 'utf8').toLowerCase();

test('job and receipt ledger tables have stable identity and idempotency constraints', () => {
  assert.match(sql, /create table if not exists public\.hf_jobs/);
  assert.match(sql, /unique \(owner_id, local_job_id\)/);
  assert.match(sql, /unique \(owner_id, idempotency_key\)/);
  assert.match(sql, /create table if not exists public\.hf_inference_receipts/);
  assert.match(sql, /unique \(job_id, inference_sequence\)/);
  assert.match(sql, /foreign key \(job_id, owner_id\)/);
});

test('execution lifecycle cannot claim a queued job has started', () => {
  assert.match(sql, /state = 'queued' and execution_started_at is null and completed_at is null/);
  assert.match(sql, /state = 'running' and execution_started_at is not null and completed_at is null/);
  assert.match(sql, /state in \('succeeded', 'failed', 'blocked'\) and completed_at is not null/);
});

test('receipt evidence distinguishes actual from simulated and requires provider proof for actual calls', () => {
  assert.match(sql, /evidence_class in \('actual', 'simulated'\)/);
  assert.match(sql, /evidence_class <> 'actual' or status <> 'succeeded' or provider_request_id is not null/);
  assert.match(sql, /response_sha256 ~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(sql, /receipt_sha256 ~ '\^\[a-f0-9\]\{64\}\$'/);
});

test('RLS is enabled and authenticated access is owner-scoped read-only', () => {
  assert.match(sql, /alter table public\.hf_jobs enable row level security/);
  assert.match(sql, /alter table public\.hf_inference_receipts enable row level security/);
  assert.match(sql, /using \(owner_id = \(select auth\.uid\(\)\)\)/);
  assert.match(sql, /grant select on public\.hf_jobs to authenticated/);
  assert.match(sql, /grant select on public\.hf_inference_receipts to authenticated/);
  assert.doesNotMatch(sql, /grant insert on public\.hf_jobs to authenticated/);
  assert.doesNotMatch(sql, /grant insert on public\.hf_inference_receipts to authenticated/);
});

test('receipt ledger has no service-role update or delete grant', () => {
  assert.match(sql, /revoke update, delete, truncate, references, trigger on public\.hf_inference_receipts from service_role/);
  assert.match(sql, /grant select, insert on public\.hf_inference_receipts to service_role/);
});

test('migration contains no embedded credentials or remote project mutation', () => {
  assert.doesNotMatch(sql, /sb_secret_[a-z0-9_]+/);
  assert.doesNotMatch(sql, /service_role\s*[:=]\s*['"][^'"]+/);
  assert.doesNotMatch(sql, /https:\/\//);
});

test('job ledger persists the exact pinned source commit SHA', () => {
  const provenance = fs.readFileSync(path.join(__dirname, 'migrations', '20261229000300_hf_jobs_source_sha.sql'), 'utf8').toLowerCase();
  assert.match(provenance, /add column if not exists source_sha text/);
  assert.match(provenance, /source_sha ~ '\^\[a-f0-9\]\{40\}\$'/);
});

test('job ledger provenance is append-only after insert', () => {
  const appendOnly = fs.readFileSync(path.join(__dirname, 'migrations', '20261229000400_hf_jobs_append_only.sql'), 'utf8').toLowerCase();
  assert.match(appendOnly, /revoke update, delete, truncate, references, trigger on public\.hf_jobs from service_role/);
  assert.match(appendOnly, /grant select, insert on public\.hf_jobs to service_role/);
});
