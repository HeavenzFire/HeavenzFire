'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { executeApprovedPlan, buildApprovalGoal, ARTIFACT_ROOT } = require('./agentic-executor.cjs');
const { createDpapiApprovalVerifier, signApprovalEvidence } = require('../LocalOrchestrator/dpapi-approval-verifier.cjs');

const allowedPolicy = { entries: [], preferences: { consentGranted: true } };
const taskId = '11111111-1111-4111-8111-111111111111';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'angelus-exec-'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'brief.txt'), 'bounded objective');
  return { root, ledger: path.join(ARTIFACT_ROOT, 'evidence.jsonl') };
}
function evidenceFor(args) {
  const taskGoal = buildApprovalGoal(args);
  return { version: 1, approvalId: '22222222-2222-4222-8222-222222222222',
    approvedBy: 'test-owner', reason: 'test-only approval', taskId,
    goalHash: crypto.createHash('sha256').update(taskGoal).digest('hex'), action: 'execute_task' };
}
function testVerifier({ action, subject, evidence }) {
  if (action !== 'execute_task' || evidence.taskId !== subject.taskId ||
      evidence.goalHash !== subject.goalHash || evidence.approvedBy !== 'test-owner') {
    throw new Error('approval_context_mismatch');
  }
  return { approved: true, approvalId: evidence.approvalId, approvedBy: evidence.approvedBy,
    reason: evidence.reason, method: 'test-verifier', verifiedAt: '2026-12-22T00:00:00.000Z' };
}
async function runPlan(args, verifier = testVerifier, evidence = evidenceFor(args)) {
  return executeApprovedPlan({ ...args, taskGoal: buildApprovalGoal(args), approvalVerifier: verifier, taskId, approvalEvidence: evidence });
}

test('reads only with capability and task-bound trusted approval; ledger contains no file contents', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'read-1', type: 'read_file', path: 'docs/brief.txt' }] };
    const out = await runPlan(args);
    assert.equal(out.results[0].content, 'bounded objective');
    assert.equal(out.approval.approvalId, '22222222-2222-4222-8222-222222222222');
    const ledger = fs.readFileSync(path.join(f.root, f.ledger), 'utf8');
    assert.ok(ledger.includes('read-1'));
    assert.ok(ledger.includes('test-verifier'));
    assert.ok(!ledger.includes('bounded objective'));
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('creates a new artifact only under dedicated directory with trusted approval', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'write-1', type: 'create_artifact', path: ARTIFACT_ROOT + '/launch-note.txt', content: 'launch milestone' }] };
    const out = await runPlan(args);
    assert.equal(out.results[0].status, 'completed');
    assert.equal(fs.readFileSync(path.join(f.root, ARTIFACT_ROOT, 'launch-note.txt'), 'utf8'), 'launch milestone');
    assert.equal(fs.statSync(path.join(f.root, ARTIFACT_ROOT, 'launch-note.txt')).mode & 0o777, 0o600);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('abstains when capability is absent, path escapes, or operation is not allowlisted', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: [], sessionPolicy: allowedPolicy,
      plan: [
        { id: 'no-read', type: 'read_file', path: 'docs/brief.txt' },
        { id: 'escape', type: 'create_artifact', path: '../outside.txt', content: 'x' },
        { id: 'shell', type: 'run_shell', command: 'echo unsafe' }
      ] };
    const out = await runPlan(args);
    assert.deepEqual(out.results.map(x => x.status), ['abstained', 'abstained', 'abstained']);
    assert.equal(fs.existsSync(path.join(f.root, 'outside.txt')), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects sensitive-looking paths and refuses artifact overwrite', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read', 'artifact.create'], sessionPolicy: allowedPolicy,
      plan: [
        { id: 'secret', type: 'read_file', path: 'docs/credentials.json' },
        { id: 'first', type: 'create_artifact', path: ARTIFACT_ROOT + '/same.txt', content: 'one' },
        { id: 'second', type: 'create_artifact', path: ARTIFACT_ROOT + '/same.txt', content: 'two' }
      ] };
    const out = await runPlan(args);
    assert.equal(out.results[0].status, 'abstained');
    assert.equal(out.results[1].status, 'completed');
    assert.equal(out.results[2].status, 'abstained');
    assert.equal(fs.readFileSync(path.join(f.root, ARTIFACT_ROOT, 'same.txt'), 'utf8'), 'one');
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects symlink traversal and ledger paths outside artifact directory', async () => {
  const f = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'angelus-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'not for reading');
    fs.symlinkSync(outside, path.join(f.root, 'linked'), 'dir');
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'symlink', type: 'read_file', path: 'linked/secret.txt' }] };
    const out = await runPlan(args);
    assert.equal(out.results[0].status, 'abstained');
    await assert.rejects(() => runPlan({ ...args, ledgerPath: '../outside-ledger.jsonl', plan: [] }), /path_denied|ledger_path_outside/);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('fails closed before filesystem work when policy is missing, opted out, over budget, or sensitive work lacks local inference', async () => {
  const f = fixture();
  try {
    const base = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'],
      plan: [{ id: 'must-not-run', type: 'create_artifact', path: ARTIFACT_ROOT + '/blocked.txt', content: 'no' }] };
    await assert.rejects(() => runPlan({ ...base, sessionPolicy: undefined }), /session_policy_invalid/);
    await assert.rejects(() => runPlan({ ...base, sessionPolicy: { entries: [], preferences: { consentGranted: true, optOutRequested: true } } }), /session_policy_denied:PAUSE/);
    await assert.rejects(() => runPlan({ ...base, sessionPolicy: { entries: [], preferences: { consentGranted: true }, budget: { requestsUsed: 1, maxRequests: 1 } } }), /session_policy_denied:PAUSE/);
    await assert.rejects(() => runPlan({ ...base, sessionPolicy: { entries: [], preferences: { consentGranted: true }, sensitiveWork: true, localInference: { provider: 'remote', available: true } } }), /session_policy_denied:ABSTAIN/);
    assert.equal(fs.existsSync(path.join(f.root, ARTIFACT_ROOT, 'blocked.txt')), false);
    assert.equal(fs.existsSync(path.join(f.root, f.ledger)), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects capability names outside executor allowlist', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['workspace.read', 'shell.execute'],
      sessionPolicy: allowedPolicy, plan: [] };
    await assert.rejects(() => runPlan(args), /capability_not_allowlisted/);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('rejects missing, invalid, stale-context, and altered-plan approval evidence before action', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'protected', type: 'create_artifact', path: ARTIFACT_ROOT + '/protected.txt', content: 'must not write' }] };
    await assert.rejects(() => executeApprovedPlan({ ...args, taskGoal: buildApprovalGoal(args), taskId, approvalVerifier: testVerifier }), /trusted_approval_evidence_required/);
    const badVerifier = () => { throw new Error('signature_invalid'); };
    await assert.rejects(() => runPlan(args, badVerifier), /trusted_approval_evidence_rejected/);
    const evidence = evidenceFor(args);
    evidence.goalHash = '0'.repeat(64);
    await assert.rejects(() => runPlan(args, testVerifier, evidence), /trusted_approval_evidence_rejected/);
    const changed = { ...args, plan: [{ ...args.plan[0], content: 'altered after approval' }] };
    await assert.rejects(() => executeApprovedPlan({ ...changed, taskGoal: buildApprovalGoal(changed), taskId, approvalVerifier: testVerifier, approvalEvidence: evidenceFor(args) }), /trusted_approval_evidence_rejected/);
    assert.equal(fs.existsSync(path.join(f.root, ARTIFACT_ROOT, 'protected.txt')), false);
    assert.equal(fs.existsSync(path.join(f.root, f.ledger)), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('accepts real HMAC approval evidence and rejects replay against a modified plan', async () => {
  const f = fixture();
  try {
    const args = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'], sessionPolicy: allowedPolicy,
      plan: [{ id: 'signed', type: 'create_artifact', path: ARTIFACT_ROOT + '/signed.txt', content: 'signed approval' }] };
    const taskGoal = buildApprovalGoal(args);
    const goalHash = crypto.createHash('sha256').update(taskGoal).digest('hex');
    const key = Buffer.alloc(32, 7).toString('base64');
    const approvalVerifier = createDpapiApprovalVerifier(key);
    const approvalEvidence = signApprovalEvidence(key, {
      action: 'execute_task', taskId, goalHash,
      approvalId: '33333333-3333-4333-8333-333333333333',
      approvedBy: 'test-owner', reason: 'cryptographic regression test',
      issuedAt: new Date().toISOString()
    });
    const out = await executeApprovedPlan({ ...args, taskId, taskGoal, approvalEvidence, approvalVerifier });
    assert.equal(out.results[0].status, 'completed');
    const changed = { ...args, plan: [{ ...args.plan[0], content: 'modified after approval' }] };
    await assert.rejects(() => executeApprovedPlan({
      ...changed, taskId, taskGoal: buildApprovalGoal(changed), approvalEvidence, approvalVerifier
    }), /trusted_approval_evidence_rejected/);
    assert.equal(fs.readFileSync(path.join(f.root, ARTIFACT_ROOT, 'signed.txt'), 'utf8'), 'signed approval');
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('prevalidates the complete plan and aggregate request budget before the first side effect', async () => {
  const f = fixture();
  try {
    const first = { id: 'first', type: 'create_artifact', path: ARTIFACT_ROOT + '/first.txt', content: 'first' };
    const duplicate = { id: 'first', type: 'create_artifact', path: ARTIFACT_ROOT + '/second.txt', content: 'second' };
    const duplicatePlan = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'],
      sessionPolicy: allowedPolicy, plan: [first, duplicate] };
    await assert.rejects(() => runPlan(duplicatePlan), /task_invalid_or_duplicate/);
    const overBudget = { workspace: f.root, ledgerPath: f.ledger, capabilities: ['artifact.create'],
      sessionPolicy: { entries: [], preferences: { consentGranted: true }, budget: { requestsUsed: 0, maxRequests: 1 } },
      plan: [first, { ...first, id: 'second', path: ARTIFACT_ROOT + '/second.txt' }] };
    await assert.rejects(() => runPlan(overBudget), /session_policy_denied:PAUSE/);
    assert.equal(fs.existsSync(path.join(f.root, ARTIFACT_ROOT, 'first.txt')), false);
    assert.equal(fs.existsSync(path.join(f.root, ARTIFACT_ROOT, 'second.txt')), false);
    assert.equal(fs.existsSync(path.join(f.root, f.ledger)), false);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
