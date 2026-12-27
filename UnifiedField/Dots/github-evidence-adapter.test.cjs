'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { ENVELOPE_SCHEMA, createDispatchLedger, createGithubEvidenceAdapter } = require('./github-evidence-adapter.cjs');

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-github-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ledgerPath = path.join(root, 'github-dispatch.jsonl');
  const ledger = createDispatchLedger({ filePath: ledgerPath });
  const now = options.now || (() => 1700000000000);
  const workflowAllowlist = ['dots-hardbake.yml'];
  const envelope = {
    schema: ENVELOPE_SCHEMA,
    taskId: crypto.randomUUID(),
    idempotencyKey: crypto.randomUUID(),
    inputDigest: 'a'.repeat(64),
    sourceCommit: 'b'.repeat(40),
    workflowId: 'dots-hardbake.yml',
    ref: 'hardbake/local-orchestrator-dots',
    capabilities: ['review', 'test'],
    expiresAt: now() + 60000
  };
  const adapter = createGithubEvidenceAdapter({
    enabled: true, workflowAllowlist, ledger, now,
    credentialProvider: async () => 'github-test-token-' + 'x'.repeat(24),
    transport: async () => ({ status: 204 }),
    evidenceVerifier: async () => true
  });
  return { root, ledgerPath, ledger, now, envelope, adapter, workflowAllowlist };
}

function markAccepted(f) {
  f.ledger.reserve(f.envelope);
  f.ledger.update(f.envelope.idempotencyKey, 'accepted', 'test_verified_dispatch');
}

test('dispatch is disabled by default and performs no transport', async () => {
  let calls = 0;
  const adapter = createGithubEvidenceAdapter({ transport: async () => { calls++; return { status: 204 }; } });
  assert.deepEqual(await adapter.dispatch({}), { status: 'disabled', reason: 'github_dispatch_disabled' });
  assert.equal(calls, 0);
});

test('dispatch rejects main, non-allowlisted workflows, and expired envelopes', async t => {
  const f = fixture(t);
  await assert.rejects(f.adapter.dispatch({ ...f.envelope, ref: 'main' }), { code: 'dispatch_ref_not_allowed' });
  await assert.rejects(f.adapter.dispatch({ ...f.envelope, workflowId: 'untrusted.yml' }), { code: 'workflow_not_allowlisted' });
  await assert.rejects(f.adapter.dispatch({ ...f.envelope, expiresAt: f.now() }), { code: 'dispatch_expiry_invalid' });
});

test('dispatch sends only opaque task binding to an injected transport and persists idempotency', async t => {
  const f = fixture(t);
  let calls = 0;
  let captured;
  const adapter = createGithubEvidenceAdapter({
    enabled: true, workflowAllowlist: f.workflowAllowlist, ledger: f.ledger, now: f.now,
    credentialProvider: async () => 'github-test-token-' + 'x'.repeat(24),
    transport: async request => { calls++; captured = request; return { status: 204 }; }
  });
  const first = await adapter.dispatch(f.envelope);
  const second = await adapter.dispatch(f.envelope);
  assert.equal(first.status, 'accepted');
  assert.equal(second.status, 'duplicate');
  assert.equal(calls, 1);
  assert.equal(captured.method, 'POST');
  assert.equal(captured.body.ref, f.envelope.ref);
  assert.equal(captured.body.inputs.task_digest, f.envelope.inputDigest);
  assert.equal(JSON.stringify(captured.body).includes('github-test-token'), false);
  assert.equal(fs.readFileSync(f.ledgerPath, 'utf8').includes('github-test-token'), false);
  const recovered = createDispatchLedger({ filePath: f.ledgerPath });
  assert.equal(recovered.getDispatch(f.envelope.idempotencyKey).state, 'accepted');
});

test('uncertain transport outcome is persisted and never retried automatically', async t => {
  const f = fixture(t);
  let calls = 0;
  const adapter = createGithubEvidenceAdapter({
    enabled: true, workflowAllowlist: f.workflowAllowlist, ledger: f.ledger, now: f.now,
    credentialProvider: async () => 'github-test-token-' + 'x'.repeat(24),
    transport: async () => { calls++; throw new Error('connection_lost_after_send'); }
  });
  assert.equal((await adapter.dispatch(f.envelope)).status, 'unknown');
  assert.equal((await adapter.dispatch(f.envelope)).status, 'duplicate');
  assert.equal(calls, 1);
  assert.equal(f.ledger.getDispatch(f.envelope.idempotencyKey).state, 'unknown');
});

test('reconciliation requires exact verified run, artifact, commit, and current fenced lease', async t => {
  markAccepted(f);
  const f = fixture(t);
  const lease = { status: 'leased', workerId: 'peer-a', leaseGeneration: 3, leaseUntil: f.now() + 30000 };
  const evidence = {
    taskId: f.envelope.taskId, idempotencyKey: f.envelope.idempotencyKey,
    inputDigest: f.envelope.inputDigest, workflowId: f.envelope.workflowId,
    ref: f.envelope.ref, headSha: f.envelope.sourceCommit, runId: 9001,
    runStatus: 'completed', conclusion: 'success', artifactId: 7001,
    artifactDigest: 'sha256:' + 'c'.repeat(64), artifactExpiresAt: f.now() + 60000,
    workerId: 'peer-a', leaseGeneration: 3, issuedAt: f.now()
  };
  const result = await f.adapter.reconcile(f.envelope, evidence, lease);
  assert.equal(result.status, 'reconciled');
  assert.equal(result.evidence.runId, 9001);
  assert.equal((await f.adapter.reconcile(f.envelope, evidence, lease)).reason, 'duplicate_workflow_run_delivery');
});

test('branch drift and task substitution are rejected', async t => {
  markAccepted(f);
  const f = fixture(t);
  const evidence = {
    taskId: f.envelope.taskId, idempotencyKey: f.envelope.idempotencyKey,
    inputDigest: f.envelope.inputDigest, workflowId: f.envelope.workflowId,
    ref: f.envelope.ref, headSha: 'd'.repeat(40), runId: 9002,
    runStatus: 'completed', conclusion: 'success', artifactId: 7002,
    artifactDigest: 'e'.repeat(64), artifactExpiresAt: f.now() + 60000,
    workerId: 'peer-a', leaseGeneration: 1, issuedAt: f.now()
  };
  assert.equal((await f.adapter.reconcile(f.envelope, evidence, { status: 'leased', workerId: 'peer-a', leaseGeneration: 1, leaseUntil: f.now() + 10000 })).reason, 'task_or_branch_binding_mismatch');
});

test('partial acknowledgement, expired artifacts, stale leases, and clock skew abstain', async t => {
  markAccepted(f);
  const f = fixture(t);
  const base = {
    taskId: f.envelope.taskId, idempotencyKey: f.envelope.idempotencyKey,
    inputDigest: f.envelope.inputDigest, workflowId: f.envelope.workflowId,
    ref: f.envelope.ref, headSha: f.envelope.sourceCommit, runId: 9003,
    runStatus: 'completed', conclusion: 'success', artifactId: 7003,
    artifactDigest: 'f'.repeat(64), artifactExpiresAt: f.now() + 60000,
    workerId: 'peer-a', leaseGeneration: 2, issuedAt: f.now()
  };
  const lease = { status: 'leased', workerId: 'peer-a', leaseGeneration: 2, leaseUntil: f.now() + 10000 };
  assert.equal((await f.adapter.reconcile(f.envelope, { ...base, partialAcknowledgement: true }, lease)).status, 'abstain');
  assert.equal((await f.adapter.reconcile(f.envelope, { ...base, runId: 9004, artifactExpiresAt: f.now() - 1 }, lease)).reason, 'artifact_expired_or_expiry_missing');
  assert.equal((await f.adapter.reconcile(f.envelope, { ...base, runId: 9005, issuedAt: f.now() + 60000 }, lease)).reason, 'evidence_clock_skew_exceeded');
  assert.equal((await f.adapter.reconcile(f.envelope, { ...base, runId: 9006 }, { ...lease, leaseUntil: f.now() - 1 })).reason, 'lease_expired_or_fencing_mismatch');
});

test('missing trusted evidence verifier abstains without trusting caller fields', async t => {
  const f = fixture(t);
  const adapter = createGithubEvidenceAdapter({ enabled: true, workflowAllowlist: f.workflowAllowlist, ledger: f.ledger, now: f.now });
  const result = await adapter.reconcile(f.envelope, { runStatus: 'completed', conclusion: 'success' }, {});
  assert.equal(result.status, 'abstain');
  assert.equal(result.reason, 'trusted_github_evidence_verifier_missing');
});

test('hash-chained dispatch ledger detects tampering and malformed tails', t => {
  const f = fixture(t);
  f.ledger.reserve(f.envelope);
  const raw = fs.readFileSync(f.ledgerPath, 'utf8');
  fs.writeFileSync(f.ledgerPath, raw.replace(f.envelope.taskId, crypto.randomUUID()), 'utf8');
  assert.throws(() => createDispatchLedger({ filePath: f.ledgerPath }), { code: 'dispatch_ledger_integrity_failure' });
});
