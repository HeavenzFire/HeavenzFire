'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createTaskRecord
} = require('./shared-task-contract.cjs');
const {
  RISK
} = require('./autonomy-core.cjs');
const {
  signApproval,
  generateEd25519KeyPair,
  createEd25519ApprovalVerifier
} = require('./ed25519-approval-broker.cjs');
const {
  createGovernedAdmissionCoordinator,
  taskDigest
} = require('./governed-admission-coordinator.cjs');

function fixture(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-governed-admission-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keys = generateEd25519KeyPair();
  const ledgerPath = path.join(dir, 'evidence.jsonl');
  const approvalVerifier = createEd25519ApprovalVerifier({
    publicKey: keys.publicKey,
    stateDir: path.join(dir, 'nonces')
  });
  const policy = {
    allowActions: ['analyze_fixture', 'write_fixture'],
    denyActions: [],
    riskByAction: {
      analyze_fixture: RISK.COMPUTE,
      write_fixture: RISK.REVERSIBLE_WRITE
    }
  };
  const coordinator = createGovernedAdmissionCoordinator({
    ledgerPath,
    approvalVerifier,
    policy,
    safety: { enabled: true, killSwitch: false, isolationVerified: true },
    budget: { remainingEnergyWh: 10, remainingRuntimeMs: 5000 },
    estimated: { energyWh: 1, runtimeMs: 500 },
    ...overrides
  });
  return { dir, keys, ledgerPath, coordinator, policy };
}

function task(source = 'test-suite') {
  return createTaskRecord({
    taskId: 'task-00000001',
    source,
    goal: 'Analyze a deterministic local fixture.'
  });
}

function signed(keys, taskRecord, action, nonce = '0123456789abcdefghijklmnopqrstuv') {
  const subject = { taskId: taskRecord.taskId, action, taskDigest: taskDigest(taskRecord) };
  return signApproval({
    privateKey: keys.privateKey,
    action,
    subject,
    approvedBy: 'authorized-human',
    reason: 'Reviewed the exact task digest and approved the scoped action.',
    nonce
  });
}

test('compute admission requires verified evidence and records one decision', async t => {
  const f = fixture(t);
  const result = await f.coordinator.admit({
    taskRecord: task(),
    action: 'analyze_fixture',
    riskClass: RISK.COMPUTE,
    evidence: { status: 'verified', refs: ['sha256:' + 'a'.repeat(64)] }
  });
  assert.equal(result.decision, 1);
  assert.equal(result.label, 'allow');
  assert.match(result.evidenceHead, /^[a-f0-9]{64}$/);
  assert.deepEqual(f.coordinator.verifyEvidenceLedger().count, 1);
});

test('missing evidence abstains and does not dispatch or mutate task state', async t => {
  const f = fixture(t);
  const record = task();
  const result = await f.coordinator.admit({
    taskRecord: record,
    action: 'analyze_fixture',
    riskClass: RISK.COMPUTE
  });
  assert.equal(result.decision, 0);
  assert.equal(result.label, 'abstain');
  assert.equal(record.status, 'proposed');
  assert.equal(record.approvalState, 'pending');
});

test('reversible write requires a signed approval bound to the exact task digest', async t => {
  const f = fixture(t);
  const record = task();
  const approvalEvidence = signed(f.keys, record, 'write_fixture');
  const result = await f.coordinator.admit({
    taskRecord: record,
    action: 'write_fixture',
    riskClass: RISK.REVERSIBLE_WRITE,
    evidence: { status: 'verified', refs: ['sha256:' + 'b'.repeat(64)] },
    approvalEvidence
  });
  assert.equal(result.decision, 1);
  assert.equal(typeof result.approvalId, 'string');
});

test('approval for a changed task is rejected', async t => {
  const f = fixture(t);
  const original = task();
  const approvalEvidence = signed(f.keys, original, 'write_fixture');
  const changed = { ...original, goal: 'Different task after approval.' };
  const result = await f.coordinator.admit({
    taskRecord: changed,
    action: 'write_fixture',
    riskClass: RISK.REVERSIBLE_WRITE,
    evidence: { status: 'verified', refs: ['sha256:' + 'c'.repeat(64)] },
    approvalEvidence
  });
  assert.equal(result.decision, -1);
  assert.ok(result.reasons.includes('approval_rejected'));
});

test('approval replay is rejected by the shared admission boundary', async t => {
  const f = fixture(t);
  const record = task();
  const approvalEvidence = signed(f.keys, record, 'write_fixture');
  const args = {
    taskRecord: record,
    action: 'write_fixture',
    riskClass: RISK.REVERSIBLE_WRITE,
    evidence: { status: 'verified', refs: ['sha256:' + 'd'.repeat(64)] },
    approvalEvidence
  };
  assert.equal((await f.coordinator.admit(args)).decision, 1);
  const replay = await f.coordinator.admit(args);
  assert.equal(replay.decision, -1);
  assert.ok(replay.reasons.includes('approval_rejected'));
});

test('incomplete evidence does not consume a one-time approval', async t => {
  const f = fixture(t);
  const record = task();
  const approvalEvidence = signed(f.keys, record, 'write_fixture');
  const incomplete = await f.coordinator.admit({
    taskRecord: record,
    action: 'write_fixture',
    riskClass: RISK.REVERSIBLE_WRITE,
    evidence: { status: 'incomplete', refs: [] },
    approvalEvidence
  });
  assert.equal(incomplete.decision, 0);
  assert.ok(incomplete.reasons.includes('evidence_incomplete'));

  const verified = await f.coordinator.admit({
    taskRecord: record,
    action: 'write_fixture',
    riskClass: RISK.REVERSIBLE_WRITE,
    evidence: { status: 'verified', refs: ['sha256:' + '9'.repeat(64)] },
    approvalEvidence
  });
  assert.equal(verified.decision, 1);
});

test('irreversible work is denied even with valid signed approval', async t => {
  const f = fixture(t, {
    policy: {
      allowActions: ['write_fixture'],
      denyActions: [],
      riskByAction: { write_fixture: RISK.IRREVERSIBLE }
    }
  });
  const record = task();
  const approvalEvidence = signed(f.keys, record, 'write_fixture');
  const result = await f.coordinator.admit({
    taskRecord: record,
    action: 'write_fixture',
    riskClass: RISK.IRREVERSIBLE,
    evidence: { status: 'verified', refs: ['sha256:' + 'e'.repeat(64)] },
    approvalEvidence
  });
  assert.equal(result.decision, -1);
  assert.ok(result.reasons.includes('irreversible_action_forbidden'));
});

test('proposed task contract is not silently transitioned by admission', async t => {
  const f = fixture(t);
  const record = task();
  await f.coordinator.admit({
    taskRecord: record,
    action: 'analyze_fixture',
    riskClass: RISK.COMPUTE,
    evidence: { status: 'verified', refs: ['sha256:' + 'f'.repeat(64)] }
  });
  assert.equal(record.status, 'proposed');
  assert.equal(record.approvalState, 'pending');
});

test('invalid ledger prevents coordinator startup', t => {
  const f = fixture(t);
  fs.writeFileSync(f.ledgerPath, '{invalid-json\n', 'utf8');
  assert.throws(() => createGovernedAdmissionCoordinator({
    ledgerPath: f.ledgerPath,
    policy: f.policy,
    safety: { enabled: true, killSwitch: false, isolationVerified: true },
    budget: { remainingEnergyWh: 1, remainingRuntimeMs: 1 },
    estimated: { energyWh: 0, runtimeMs: 0 }
  }), /Invalid JSON/);
});
