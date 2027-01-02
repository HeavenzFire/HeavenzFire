'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createEd25519ApprovalVerifier, createApprovalVerifierFromEnv, signApproval, generateEd25519KeyPair
} = require('./ed25519-approval-broker.cjs');
const { createSQLiteCheckpointAuthority } = require('./signed-evidence-anchor-authority.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-approval-'));
  const keys = generateEd25519KeyPair();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, keys, verifier: createEd25519ApprovalVerifier({ publicKey: keys.publicKey, stateDir: dir }) };
}
const subject = { taskId: 'task-1', goalHash: 'a'.repeat(64) };
function signed(keys, overrides = {}) {
  return signApproval({
    privateKey: keys.privateKey, action: 'execute_task', subject,
    approvedBy: 'Zachary Hulse', reason: 'Reviewed the exact task and authorized this execution.',
    nonce: '0123456789abcdefghijklmnopqrstuv', ...overrides
  });
}

test('valid Ed25519 approval verifies against exact action and subject', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  const result = await f.verifier({ action: 'execute_task', subject, evidence });
  assert.equal(result.approved, true);
  assert.equal(result.approvedBy, 'Zachary Hulse');
  assert.equal(result.method, 'ed25519-human-signature');
});

test('signature cannot be reused after first successful verification', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  await f.verifier({ action: 'execute_task', subject, evidence });
  await assert.rejects(f.verifier({ action: 'execute_task', subject, evidence }), /replay_rejected/);
});

test('concurrent duplicate verification accepts exactly one request', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  const outcomes = await Promise.allSettled(Array.from({ length: 16 }, () =>
    f.verifier({ action: 'execute_task', subject, evidence })));
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(x => x.status === 'rejected').length, 15);
  for (const result of outcomes.filter(x => x.status === 'rejected')) {
    assert.match(String(result.reason), /replay_rejected/);
  }
});

test('SQLite nonce authority persists replay protection across verifier recreation', async t => {
  const f = fixture(t);
  const databasePath = path.join(f.dir, 'shared-approval-authority.sqlite3');
  const firstStore = createSQLiteCheckpointAuthority({ databasePath });
  const firstVerifier = createEd25519ApprovalVerifier({
    publicKey: f.keys.publicKey, nonceStore: firstStore, serviceId: 'task-inbox'
  });
  const evidence = signed(f.keys);
  const accepted = await firstVerifier({ action: 'execute_task', subject, evidence });
  assert.equal(accepted.approved, true);

  const restartedStore = createSQLiteCheckpointAuthority({ databasePath });
  const restartedVerifier = createEd25519ApprovalVerifier({
    publicKey: f.keys.publicKey, nonceStore: restartedStore, serviceId: 'task-inbox'
  });
  await assert.rejects(
    restartedVerifier({ action: 'execute_task', subject, evidence }),
    /approval_replay_rejected/
  );
});

test('SQLite nonce authority enforces global nonce uniqueness across service scopes', async t => {
  const f = fixture(t);
  const databasePath = path.join(f.dir, 'global-approval-authority.sqlite3');
  const nonceStore = createSQLiteCheckpointAuthority({ databasePath });
  const first = createEd25519ApprovalVerifier({
    publicKey: f.keys.publicKey, nonceStore, serviceId: 'task-inbox'
  });
  const second = createEd25519ApprovalVerifier({
    publicKey: f.keys.publicKey, nonceStore, serviceId: 'local-orchestrator'
  });
  const evidence = signed(f.keys);
  await first({ action: 'execute_task', subject, evidence });
  await assert.rejects(
    second({ action: 'execute_task', subject, evidence }),
    /approval_replay_rejected/
  );
});

test('approval is bound to action and exact subject', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  await assert.rejects(f.verifier({ action: 'create_issue', subject, evidence }), /context_invalid/);
  await assert.rejects(f.verifier({ action: 'execute_task', subject: { ...subject, goalHash: 'b'.repeat(64) }, evidence }), /context_invalid/);
});

test('modified payload and forged signature are rejected', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  evidence.payload.reason = 'Changed after signing';
  await assert.rejects(f.verifier({ action: 'execute_task', subject, evidence }), /signature_invalid/);
});

test('expired and excessive-lifetime approvals are rejected', async t => {
  const f = fixture(t);
  const expired = signed(f.keys, { now: Date.now() - 1200000, ttlMs: 60000, nonce: 'expirednonce0123456789012345678901' });
  await assert.rejects(f.verifier({ action: 'execute_task', subject, evidence: expired }), /expired_or_outside/);
  assert.throws(() => signed(f.keys, { ttlMs: 6000000, nonce: 'longttlnonce01234567890123456789012' }), /ttl_invalid/);
});

test('approval marker survives verifier recreation and blocks replay', async t => {
  const f = fixture(t);
  const evidence = signed(f.keys);
  await f.verifier({ action: 'execute_task', subject, evidence });
  const restarted = createEd25519ApprovalVerifier({ publicKey: f.keys.publicKey, stateDir: f.dir });
  await assert.rejects(restarted({ action: 'execute_task', subject, evidence }), /replay_rejected/);
});

test('invalid public keys and envelopes fail closed', async t => {
  const f = fixture(t);
  assert.throws(() => createEd25519ApprovalVerifier({ publicKey: 'not-a-key', stateDir: f.dir }), /public_key/);
  await assert.rejects(f.verifier({ action: 'execute_task', subject, evidence: { payload: {}, signature: 'x' } }));
});

test('environment configuration creates isolated replay stores per service', async t => {
  const f = fixture(t);
  const publicPath = path.join(f.dir, 'approval-public.pem');
  fs.writeFileSync(publicPath, f.keys.publicKey);
  const previousKey = process.env.HF_APPROVAL_PUBLIC_KEY_FILE;
  const previousState = process.env.HF_APPROVAL_STATE_DIR;
  const previousDatabase = process.env.HF_APPROVAL_SQLITE_DATABASE;
  t.after(() => {
    if (previousKey === undefined) delete process.env.HF_APPROVAL_PUBLIC_KEY_FILE;
    else process.env.HF_APPROVAL_PUBLIC_KEY_FILE = previousKey;
    if (previousState === undefined) delete process.env.HF_APPROVAL_STATE_DIR;
    else process.env.HF_APPROVAL_STATE_DIR = previousState;
    if (previousDatabase === undefined) delete process.env.HF_APPROVAL_SQLITE_DATABASE;
    else process.env.HF_APPROVAL_SQLITE_DATABASE = previousDatabase;
  });
  delete process.env.HF_APPROVAL_PUBLIC_KEY_FILE;
  delete process.env.HF_APPROVAL_STATE_DIR;
  delete process.env.HF_APPROVAL_SQLITE_DATABASE;
  assert.equal(createApprovalVerifierFromEnv({ serviceId: 'task-inbox' }), null);
  process.env.HF_APPROVAL_PUBLIC_KEY_FILE = publicPath;
  process.env.HF_APPROVAL_STATE_DIR = path.join(f.dir, 'services');
  const bridge = createApprovalVerifierFromEnv({ serviceId: 'task-inbox' });
  const orchestrator = createApprovalVerifierFromEnv({ serviceId: 'local-orchestrator' });
  const evidence = signed(f.keys);
  await bridge({ action: 'execute_task', subject, evidence });
  await orchestrator({ action: 'execute_task', subject, evidence });
  await assert.rejects(bridge({ action: 'execute_task', subject, evidence }), /replay_rejected/);
  await assert.rejects(orchestrator({ action: 'execute_task', subject, evidence }), /replay_rejected/);

  process.env.HF_APPROVAL_SQLITE_DATABASE = path.join(f.dir, 'env-durable-authority.sqlite3');
  delete process.env.HF_APPROVAL_STATE_DIR;
  const durableBridge = createApprovalVerifierFromEnv({ serviceId: 'global-approval' });
  const durableEvidence = signed(f.keys, { nonce: 'durableenvnonce01234567890123456789' });
  await durableBridge({ action: 'execute_task', subject, evidence: durableEvidence });
  const durableRestart = createApprovalVerifierFromEnv({ serviceId: 'global-approval' });
  await assert.rejects(
    durableRestart({ action: 'execute_task', subject, evidence: durableEvidence }),
    /approval_replay_rejected/
  );
});
