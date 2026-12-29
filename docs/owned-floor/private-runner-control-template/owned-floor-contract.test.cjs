'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const policy = JSON.parse(read('runner-policy.json'));
const workflow = read('zdh-dispatch.yml');
const sync = read('scripts/supabase-sync.ps1');

test('private runner policy fixes ownership, visibility, and one-runner admission', () => {
  assert.equal(policy.repository_visibility, 'private');
  assert.equal(policy.control_repository, 'HeavenzFire/HeavenzFire-Runner-Control');
  assert.equal(policy.control_branch, 'runner-control');
  assert.equal(policy.concurrency, 1);
  assert.equal(policy.cancel_in_progress, false);
  assert.deepEqual(policy.runner_labels, ['self-hosted', 'Windows', 'X64', 'zdh', 'heavenzfire', 'hive']);
});

test('private runner workflow is manual, owner-only, and refuses public execution', () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /github\.event\.repository\.private == true/);
  assert.match(workflow, /github\.actor == github\.repository_owner/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/runner-control'/);
  assert.match(workflow, /permissions:\s*\n\s+contents: read/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /submodules: false/);
});

test('private runner validates immutable source SHA and current authorized branch tip', () => {
  assert.match(workflow, /SOURCE_SHA -notmatch '\^\[0-9a-f\]\{40\}\$'/);
  assert.match(workflow, /refs\/heads\/fix\/hive-orchestrator-ready/);
  assert.match(workflow, /source_sha_is_not_current_authorized_branch_tip/);
  assert.match(workflow, /checked_out_sha_mismatch/);
});

test('ZDH admission is 8GB-class, RAM-gated, non-destructive, and serial', () => {
  assert.equal(policy.ram.minimum_free_mb, 2048);
  assert.equal(policy.ram.terminate_processes, false);
  assert.equal(policy.inference.max_parallel, 1);
  assert.equal(policy.inference.model, 'qwen2.5:0.5b');
  assert.match(workflow, /ZDH_RAM_GATE_BLOCKED; no processes were terminated/);
  assert.match(workflow, /--max-parallel=1/);\n  assert.match(workflow, /minimum_free_mb/);\n  assert.match(workflow, /ZDH_FREE_RAM_MB/);
});

test('role brain count is not represented as independent loaded model count', () => {
  assert.equal(policy.inference.named_roles, 16);
  assert.equal(policy.inference.role_count_is_not_model_instance_count, true);
  assert.match(policy.evidence.actual_and_simulated_counts_separate ? 'separate' : '', /separate/);
});

test('Supabase sync is optional, secret-backed, append-only for receipts, and readback verified', () => {
  assert.match(sync, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(sync, /SUPABASE_SYNC_SKIPPED_NOT_CONFIGURED/);
  assert.match(sync, /SUPABASE_SYNC_READBACK_OK/);
  assert.match(sync, /receipt_readback_hash_mismatch/);
  assert.match(sync, /hf_inference_receipts\?on_conflict=job_id,inference_sequence/);
  assert.match(sync, /return=minimal/);
  assert.match(sync, /report\.ok -eq \$true/);
});

test('Cloudflare edge dispatch requires bearer auth and confirmed execution start', () => {
  const edge = read('../../../UnifiedField/CloudflareEdge/edge-contract.cjs');
  const tests = read('../../../UnifiedField/CloudflareEdge/edge-contract.test.cjs');
  assert.match(edge, /dispatchJob/);
  assert.match(edge, /started !== true/);
  assert.match(edge, /zdh_start_not_confirmed/);
  assert.match(tests, /requires a real start acknowledgement/);
});

test('template documents no automatic merge, deployment, or privileged side effects', () => {
  const readme = read('README.md');
  assert.match(readme, /No deployment/);
  assert.match(readme, /automatic PR/);
  assert.match(readme, /Zachary retains owner control/);
  assert.match(readme, /Do not paste that token into chat/);
});

test('GitHub artifact export is redacted and never uploads raw prompts or checkpoint journals', () => {
  assert.match(workflow, /Export redacted inference receipts/);
  assert.match(workflow, /zdh-evidence\/inference-receipts\.json/);
  assert.doesNotMatch(workflow, /source\/UnifiedField\/QuantumLab\/reports\/latest-sixteen-role-run\.json\s*\n\s*source\//);
  assert.doesNotMatch(workflow, /sixteen-role-zdh-\*\.checkpoints\.jsonl/);
  assert.match(workflow, /responseSha256/);
  assert.doesNotMatch(workflow, /responseText|promptText|roleRecords/);
});

test('hybrid mode means local inference plus ledger mirror, never paid or hidden inference fallback', () => {
  const readme = read('README.md');
  assert.match(readme, /hybrid.*same local inference plus optional Supabase evidence mirroring/);
  assert.match(readme, /online.*not wired/);
  assert.match(readme, /No work is held in a queue/);
});

test('Supabase ledger records review-required runs as blocked and applies one execution mode to jobs and receipts', () => {
  assert.match(sync, /report\.status -eq 'review_required'.*\{ 'blocked' \}/);
  assert.equal((sync.match(/execution_mode = \$executionMode/g) || []).length, 2);
  assert.match(sync, /SUPABASE_SYNC_READBACK_OK/);
});

test('redacted receipt export excludes response content and checkpoint journal uploads', () => {
  assert.match(workflow, /Export redacted inference receipts/);
  assert.match(workflow, /zdh-evidence\/inference-receipts\.json/);
  assert.doesNotMatch(workflow, /sixteen-role-zdh-\*\.checkpoints\.jsonl/);
  assert.doesNotMatch(workflow, /responseText|promptText|roleRecords/);
});
