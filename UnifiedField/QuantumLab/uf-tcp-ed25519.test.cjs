'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateEd25519KeyPair,
  issueTaskChallenge,
  verifyTaskChallenge,
  signWorkerResult,
  InMemoryNonceStore,
  verifyWorkerResult,
  createAuditRecord,
  verifyAuditChain,
  digestJson
} = require('./uf-tcp-ed25519.cjs');

function fixture() {
  const coordinator = generateEd25519KeyPair();
  const worker = generateEd25519KeyPair();
  const coordinatorKeys = { 'coordinator-a:coord-k1': { publicKey: coordinator.publicKey } };
  const workerKeys = { 'worker-a:worker-k1': { publicKey: worker.publicKey } };
  const now = 1_800_000_000_000;
  const payload = { task: 'calculate', value: 21 };
  const output = { answer: 42 };
  const evidence = { independentCheck: 'recomputed', verifier: 'verifier-2' };
  const signedChallenge = issueTaskChallenge({
    taskId: 'task-001', payload, coordinatorId: 'coordinator-a', keyId: 'coord-k1',
    privateKey: coordinator.privateKey, now, ttlMs: 30_000
  });
  const signedResult = signWorkerResult({
    signedChallenge, output, evidence, workerId: 'worker-a', keyId: 'worker-k1',
    privateKey: worker.privateKey, issuedAt: now + 100
  });
  return { coordinatorKeys, workerKeys, now, payload, output, evidence, signedChallenge, signedResult };
}

test('creates and verifies a coordinator-signed, task-bound, short-lived challenge', () => {
  const f = fixture();
  assert.equal(verifyTaskChallenge({ signedChallenge: f.signedChallenge, coordinatorKeys: f.coordinatorKeys, now: f.now + 200 }).ok, true);
  assert.equal(f.signedChallenge.challenge.payloadSha256, digestJson(f.payload));
  assert.equal(f.signedChallenge.challenge.nonce.length, 64);
});

test('rejects a challenge whose signed task fields are altered', () => {
  const f = fixture();
  const changed = {
    ...f.signedChallenge,
    challenge: { ...f.signedChallenge.challenge, taskId: 'other-task' }
  };
  assert.equal(verifyTaskChallenge({ signedChallenge: changed, coordinatorKeys: f.coordinatorKeys, now: f.now }).reason, 'challenge_signature_invalid');
});

test('rejects a forged challenge and a revoked coordinator key', () => {
  const f = fixture();
  const forged = { ...f.signedChallenge, signature: 'Zm9yZ2Vk' };
  assert.equal(verifyTaskChallenge({ signedChallenge: forged, coordinatorKeys: f.coordinatorKeys, now: f.now }).ok, false);
  const revoked = { 'coordinator-a:coord-k1': { publicKey: f.coordinatorKeys['coordinator-a:coord-k1'].publicKey, revoked: true } };
  assert.equal(verifyTaskChallenge({ signedChallenge: f.signedChallenge, coordinatorKeys: revoked, now: f.now }).reason, 'coordinator_key_untrusted_or_revoked');
});

test('accepts only after signature, task binding, evidence binding, replay check, and independent verification', async () => {
  const f = fixture();
  const result = await verifyWorkerResult({
    ...f, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: async ({ output }) => output.answer === 42
  });
  assert.equal(result.decision, 1);
  assert.equal(result.label, 'ACCEPT');
  assert.match(result.evidenceDigest, /^[a-f0-9]{64}$/);
});

test('rejects output tampering even when the worker signature remains unchanged', async () => {
  const f = fixture();
  const result = await verifyWorkerResult({
    ...f, output: { answer: 43 }, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, 'output_or_evidence_digest_mismatch');
});

test('rejects a changed worker signature', async () => {
  const f = fixture();
  const changed = { ...f.signedResult, signature: f.signedResult.signature.slice(0, -2) + 'AA' };
  const result = await verifyWorkerResult({
    ...f, signedResult: changed, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, 'worker_signature_invalid');
});

test('rejects evidence tampering', async () => {
  const f = fixture();
  const result = await verifyWorkerResult({
    ...f, evidence: { independentCheck: 'forged' }, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(result.reason, 'output_or_evidence_digest_mismatch');
});

test('rejects task payload and task identifier substitution', async () => {
  const f = fixture();
  const changedPayload = await verifyWorkerResult({
    ...f, payload: { task: 'calculate', value: 22 }, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(changedPayload.reason, 'task_binding_mismatch');
  const changedTask = {
    ...f,
    signedResult: {
      ...f.signedResult,
      statement: { ...f.signedResult.statement, taskId: 'task-elsewhere' }
    }
  };
  const changedId = await verifyWorkerResult({
    ...changedTask, nonceStore: new InMemoryNonceStore(), now: f.now + 200, verifyOutput: () => true
  });
  assert.equal(changedId.reason, 'task_binding_mismatch');
});

test('rejects a replayed nonce', async () => {
  const f = fixture();
  const nonceStore = new InMemoryNonceStore();
  const args = { ...f, nonceStore, now: f.now + 200, verifyOutput: () => true };
  assert.equal((await verifyWorkerResult(args)).decision, 1);
  const replay = await verifyWorkerResult(args);
  assert.equal(replay.decision, -1);
  assert.equal(replay.reason, 'nonce_replay_detected');
});

test('abstains when no replay store or independent verifier is supplied', async () => {
  const f = fixture();
  const noStore = await verifyWorkerResult({ ...f, now: f.now + 200, verifyOutput: () => true });
  assert.equal(noStore.reason, 'durable_replay_store_required');
  const noVerifier = await verifyWorkerResult({
    ...f, nonceStore: new InMemoryNonceStore(), now: f.now + 200
  });
  assert.equal(noVerifier.decision, 0);
  assert.equal(noVerifier.reason, 'independent_output_verifier_required');
});

test('independent verifier false rejects and verifier exception abstains', async () => {
  const f1 = fixture();
  const rejected = await verifyWorkerResult({
    ...f1, nonceStore: new InMemoryNonceStore(), now: f1.now + 200, verifyOutput: () => false
  });
  assert.equal(rejected.decision, -1);
  assert.equal(rejected.reason, 'independent_output_verification_failed');
  const f2 = fixture();
  const abstained = await verifyWorkerResult({
    ...f2, nonceStore: new InMemoryNonceStore(), now: f2.now + 200,
    verifyOutput: () => { throw new Error('verifier unavailable'); }
  });
  assert.equal(abstained.decision, 0);
  assert.equal(abstained.reason, 'independent_verifier_error');
});

test('does not burn a valid nonce when the independent verifier is temporarily unavailable', async () => {
  const f = fixture();
  const nonceStore = new InMemoryNonceStore();
  const failedAttempt = await verifyWorkerResult({
    ...f, nonceStore, now: f.now + 200,
    verifyOutput: () => { throw new Error('temporary verifier outage'); }
  });
  assert.equal(failedAttempt.decision, 0);
  const retry = await verifyWorkerResult({
    ...f, nonceStore, now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(retry.decision, 1);
});

test('rejects untrusted or revoked worker signing keys', async () => {
  const f = fixture();
  const revoked = { 'worker-a:worker-k1': { publicKey: f.workerKeys['worker-a:worker-k1'].publicKey, revoked: true } };
  const result = await verifyWorkerResult({
    ...f, workerKeys: revoked, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, 'worker_key_untrusted_or_revoked');
});

test('rejects expired challenges and overlong challenge requests', () => {
  const f = fixture();
  assert.equal(verifyTaskChallenge({
    signedChallenge: f.signedChallenge, coordinatorKeys: f.coordinatorKeys, now: f.now + 30_001
  }).reason, 'challenge_expired_or_not_yet_valid');
  assert.throws(() => issueTaskChallenge({
    taskId: 'x', payload: {}, coordinatorId: 'c', keyId: 'k',
    privateKey: generateEd25519KeyPair().privateKey, now: f.now, ttlMs: 999_999
  }), /challenge_time_window_invalid/);
});

test('canonical hashing is independent of object insertion order', () => {
  assert.equal(digestJson({ b: 2, a: 1 }), digestJson({ a: 1, b: 2 }));
});

test('canonicalization rejects cyclic and non-JSON values', () => {
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => digestJson(cycle), /cyclic_value/);
  assert.throws(() => digestJson({ value: undefined }), /unsupported_object_value/);
  assert.throws(() => digestJson({ value: Number.NaN }), /non_finite_number/);
  const sparse = [];
  sparse.length = 1;
  assert.throws(() => digestJson(sparse), /sparse_or_accessor_array/);
  const extended = [];
  extended.note = 'not JSON array data';
  assert.throws(() => digestJson(extended), /non_index_array_property/);
  const accessor = {};
  Object.defineProperty(accessor, 'value', { enumerable: true, get() { throw new Error('getter must not execute'); } });
  assert.throws(() => digestJson(accessor), /accessor_property_not_supported/);
});

test('audit hash chain validates and detects altered records', () => {
  const first = createAuditRecord(null, { type: 'task-issued', taskId: 'task-1' }, 100);
  const second = createAuditRecord(first.hash, { type: 'task-accepted', taskId: 'task-1' }, 200);
  assert.equal(verifyAuditChain([first, second]).ok, true);
  const altered = [{ ...first, event: { type: 'task-issued', taskId: 'changed' } }, second];
  assert.equal(verifyAuditChain(altered).ok, false);
});

test('audit chain detects reordered, missing, and malformed records', () => {
  const first = createAuditRecord(null, { type: 'one' }, 100);
  const second = createAuditRecord(first.hash, { type: 'two' }, 200);
  assert.equal(verifyAuditChain([second, first]).ok, false);
  assert.equal(verifyAuditChain([first, { ...second, previousHash: 'f'.repeat(64) }]).ok, false);
  assert.equal(verifyAuditChain({}).ok, false);
});
