'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateEd25519KeyPair,
  issueTaskChallenge,
  verifyTaskChallenge,
  signWorkerResult,
  signVerifierAttestation,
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
    privateKey: coordinator.privateKey, now, ttlMs: 3_000
  });
  const signedResult = signWorkerResult({
    signedChallenge, output, evidence, workerId: 'worker-a', keyId: 'worker-k1',
    privateKey: worker.privateKey, issuedAt: now + 100
  });
  const verifierA = generateEd25519KeyPair();
  const verifierB = generateEd25519KeyPair();
  const verifierKeys = {
    'verifier-a:verifier-k1': { publicKey: verifierA.publicKey },
    'verifier-b:verifier-k1': { publicKey: verifierB.publicKey }
  };
  const outputSha256 = digestJson(output);
  const evidenceDigest = digestJson({ outputSha256, evidence });
  const verifierAttestations = [
    signVerifierAttestation({
      taskId: 'task-001', nonce: signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-a', keyId: 'verifier-k1', executionId: 'exec-a', isolationId: 'isolation-a',
      outputSha256, evidenceDigest, decision: 1, rationale: 'Independently recomputed the result.',
      privateKey: verifierA.privateKey, issuedAt: now + 150
    }),
    signVerifierAttestation({
      taskId: 'task-001', nonce: signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-b', keyId: 'verifier-k1', executionId: 'exec-b', isolationId: 'isolation-b',
      outputSha256, evidenceDigest, decision: 1, rationale: 'Falsification checks passed independently.',
      privateKey: verifierB.privateKey, issuedAt: now + 160
    })
  ];
  return {
    coordinatorKeys, workerKeys, verifierKeys, verifierAttestations, now, payload, output, evidence,
    coordinatorPrivateKey: coordinator.privateKey, workerPrivateKey: worker.privateKey,
    signedChallenge, signedResult
  };
}

test('creates and verifies a coordinator-signed, task-bound, short-lived challenge', () => {
  const f = fixture();
  assert.equal(verifyTaskChallenge({ signedChallenge: f.signedChallenge, coordinatorKeys: f.coordinatorKeys, now: f.now + 200 }).ok, true);
  assert.equal(f.signedChallenge.challenge.payloadSha256, digestJson(f.payload));
  assert.equal(f.signedChallenge.challenge.nonce.length, 24);
});


test('enforces the 5,000 ms maximum challenge lifetime and 96-bit nonce', () => {
  const f = fixture();
  const max = issueTaskChallenge({
    taskId: 'task-max-ttl', payload: f.payload, coordinatorId: 'coordinator-a', keyId: 'coord-k1',
    privateKey: generateEd25519KeyPair().privateKey, now: f.now, ttlMs: 5_000
  });
  assert.equal(max.challenge.expiresAt - max.challenge.issuedAt, 5_000);
  assert.equal(max.challenge.nonce.length, 24);
  assert.throws(() => issueTaskChallenge({
    taskId: 'task-over-ttl', payload: f.payload, coordinatorId: 'coordinator-a', keyId: 'coord-k1',
    privateKey: generateEd25519KeyPair().privateKey, now: f.now, ttlMs: 5_001
  }), /challenge_time_window_invalid/);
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
  const changedFirstChar = f.signedResult.signature[0] === 'A' ? 'B' : 'A';
  const changed = { ...f.signedResult, signature: changedFirstChar + f.signedResult.signature.slice(1) };
  assert.notEqual(changed.signature, f.signedResult.signature);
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

test('only one concurrent verifier can consume a task nonce', async () => {
  const f = fixture();
  const nonceStore = new InMemoryNonceStore();
  const args = {
    ...f, nonceStore, now: f.now + 200,
    verifyOutput: async () => { await Promise.resolve(); return true; }
  };
  const results = await Promise.all([
    verifyWorkerResult(args),
    verifyWorkerResult(args)
  ]);
  assert.deepEqual(results.map(x => x.decision).sort(), [-1, 1]);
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

test('requires two separately signed verifier attestations before ACCEPT', async () => {
  const f = fixture();
  const result = await verifyWorkerResult({
    ...f, verifierAttestations: [], nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(result.decision, 0);
  assert.equal(result.reason, 'two_independent_verifier_attestations_required');
});

test('rejects verifier attestation tampering and duplicate verifier identities', async () => {
  const f = fixture();
  const tampered = [
    f.verifierAttestations[0],
    { ...f.verifierAttestations[1], signature: f.verifierAttestations[0].signature }
  ];
  const badSignature = await verifyWorkerResult({
    ...f, verifierAttestations: tampered, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(badSignature.decision, 0);
  const duplicates = [f.verifierAttestations[0], f.verifierAttestations[0]];
  const duplicateResult = await verifyWorkerResult({
    ...f, verifierAttestations: duplicates, nonceStore: new InMemoryNonceStore(), now: f.now + 200,
    verifyOutput: () => true
  });
  assert.equal(duplicateResult.decision, 0);
  assert.equal(duplicateResult.reason, 'verifier_independence_insufficient');
});

test('rejects reuse of coordinator identity or signing key by a worker', async () => {
  const f = fixture();
  const coordinatorPair = generateEd25519KeyPair();
  const signedChallenge = issueTaskChallenge({
    taskId: 'task-002', payload: f.payload, coordinatorId: 'same-principal', keyId: 'same-key',
    privateKey: coordinatorPair.privateKey, now: f.now, ttlMs: 3_000
  });
  const signedResult = signWorkerResult({
    signedChallenge, output: f.output, evidence: f.evidence, workerId: 'same-principal',
    keyId: 'same-key', privateKey: coordinatorPair.privateKey, issuedAt: f.now + 100
  });
  const keys = { 'same-principal:same-key': { publicKey: coordinatorPair.publicKey } };
  const result = await verifyWorkerResult({
    ...f, signedChallenge, signedResult, coordinatorKeys: keys, workerKeys: keys,
    nonceStore: new InMemoryNonceStore(), now: f.now + 200, verifyOutput: () => true,
    verifierAttestations: []
  });
  assert.equal(result.decision, -1);
  assert.equal(result.reason, 'coordinator_worker_identity_or_key_reuse');
});

test('rejects verifier keys reused across distinct verifier labels', async () => {
  const f = fixture();
  const shared = generateEd25519KeyPair();
  const outputSha256 = digestJson(f.output);
  const evidenceDigest = digestJson({ outputSha256, evidence: f.evidence });
  const attestations = [
    signVerifierAttestation({
      taskId: 'task-001', nonce: f.signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-a', keyId: 'key-a', executionId: 'exec-a', isolationId: 'iso-a',
      outputSha256, evidenceDigest, rationale: 'first check', privateKey: shared.privateKey, issuedAt: f.now + 150
    }),
    signVerifierAttestation({
      taskId: 'task-001', nonce: f.signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-b', keyId: 'key-b', executionId: 'exec-b', isolationId: 'iso-b',
      outputSha256, evidenceDigest, rationale: 'second label, same signing key', privateKey: shared.privateKey, issuedAt: f.now + 160
    })
  ];
  const result = await verifyWorkerResult({
    ...f,
    verifierKeys: {
      'verifier-a:key-a': { publicKey: shared.publicKey },
      'verifier-b:key-b': { publicKey: shared.publicKey }
    },
    verifierAttestations: attestations,
    nonceStore: new InMemoryNonceStore(), now: f.now + 200, verifyOutput: () => true
  });
  assert.equal(result.decision, 0);
  assert.equal(result.reason, 'verifier_independence_insufficient');
});

test('rejects verifier signatures that reuse the coordinator or worker signing key', async () => {
  const f = fixture();
  const outputSha256 = digestJson(f.output);
  const evidenceDigest = digestJson({ outputSha256, evidence: f.evidence });
  const attestations = [
    signVerifierAttestation({
      taskId: 'task-001', nonce: f.signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-a', keyId: 'reused-a', executionId: 'exec-a', isolationId: 'iso-a',
      outputSha256, evidenceDigest, rationale: 'incorrectly reuses worker key',
      privateKey: f.workerPrivateKey, issuedAt: f.now + 150
    }),
    signVerifierAttestation({
      taskId: 'task-001', nonce: f.signedChallenge.challenge.nonce, workerId: 'worker-a',
      verifierId: 'verifier-b', keyId: 'reused-b', executionId: 'exec-b', isolationId: 'iso-b',
      outputSha256, evidenceDigest, rationale: 'incorrectly reuses worker key again',
      privateKey: f.workerPrivateKey, issuedAt: f.now + 160
    })
  ];
  const publicKey = f.workerKeys['worker-a:worker-k1'].publicKey;
  const result = await verifyWorkerResult({
    ...f,
    verifierKeys: {
      'verifier-a:reused-a': { publicKey },
      'verifier-b:reused-b': { publicKey }
    },
    verifierAttestations: attestations,
    nonceStore: new InMemoryNonceStore(), now: f.now + 200, verifyOutput: () => true
  });
  assert.equal(result.decision, 0);
  assert.equal(result.reason, 'verifier_key_reused_across_roles');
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

test('rejects verifier attestations timestamped outside the short challenge window', async () => {
  const f = fixture();
  const late = { ...f.verifierAttestations[1] };
  const statement = { ...late.statement, issuedAt: f.now + 40_000 };
  const lateKey = generateEd25519KeyPair();
  const lateAttestation = signVerifierAttestation({
    taskId: statement.taskId, nonce: statement.nonce, workerId: statement.workerId,
    verifierId: statement.verifierId, keyId: statement.keyId, executionId: statement.executionId,
    isolationId: statement.isolationId, outputSha256: statement.outputSha256,
    evidenceDigest: statement.evidenceDigest, decision: 1, rationale: 'late verifier',
    privateKey: lateKey.privateKey, issuedAt: f.now + 40_000
  });
  const result = await verifyWorkerResult({
    ...f,
    verifierKeys: {
      ...f.verifierKeys,
      'verifier-b:verifier-k1': { publicKey: lateKey.publicKey }
    },
    verifierAttestations: [f.verifierAttestations[0], lateAttestation],
    nonceStore: new InMemoryNonceStore(), now: f.now + 200, verifyOutput: () => true
  });
  assert.equal(result.decision, 0);
  assert.equal(result.reason, 'verifier_attestation_binding_or_decision_invalid');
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
