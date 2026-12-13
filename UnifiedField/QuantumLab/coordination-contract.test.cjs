'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  SCHEMA, LogicalClock, CoordinationKernel, createPacket, sha256, verifyLedgerText
} = require('./coordination-contract.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-coordination-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ledgerPath = path.join(dir, 'coordination.jsonl');
  const kernel = new CoordinationKernel({ ledgerPath, authorizePacket: packet => ({ principalId: 'fixture:' + packet.actor }) });
  let tick = 0;
  let packetNo = 0;
  const send = (taskId, attemptId, kind, actor, payload, dependencies) => createPacket({
    packetId: 'packet-' + (++packetNo),
    taskId, attemptId, kind, actor, logicalTick: ++tick, payload,
    ...(dependencies ? { dependencies } : {})
  });
  return { dir, ledgerPath, kernel, send };
}

test('logical clock is monotonic and rejects invalid observations', () => {
  const clock = new LogicalClock(4);
  assert.equal(clock.next(), 5);
  assert.equal(clock.observe(9), 9);
  assert.equal(clock.next(), 10);
  assert.throws(() => clock.observe(-1), /non-negative/);
});

test('packet schema rejects malformed identity, role, tick, and non-JSON payload', () => {\n  assert.throws(() => new CoordinationKernel({ ledgerPath: path.join(os.tmpdir(), 'unused-ledger.jsonl') }), /authorizePacket callback is required/);
  assert.throws(() => createPacket({ packetId: '', taskId: 't', attemptId: 'a', kind: 'PROPOSAL', actor: 'generator', logicalTick: 1, payload: {} }), /packetId/);
  assert.throws(() => createPacket({ packetId: 'p', taskId: 't', attemptId: 'a', kind: 'PROPOSAL', actor: 'executor', logicalTick: 1, payload: {} }), /not authorized/);
  assert.throws(() => createPacket({ packetId: 'p', taskId: 't', attemptId: 'a', kind: 'PROPOSAL', actor: 'generator', logicalTick: 0, payload: {} }), /logicalTick/);
  assert.throws(() => createPacket({ packetId: 'p', taskId: 't', attemptId: 'a', kind: 'PROPOSAL', actor: 'generator', logicalTick: 1, payload: { bad: undefined } }), /undefined/);
});

test('proposal, independent attestation, adversarial challenge, resolution, and commit share one ledger contract', t => {
  const { kernel, send } = fixture(t);
  const payload = { output: 'proposed artifact', sourceHash: 'abc123' };
  const proposal = send('task-a', 'attempt-1', 'PROPOSAL', 'generator', payload);
  kernel.propose(proposal);
  const evidenceHash = sha256(payload);
  kernel.attest(send('task-a', 'attempt-1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash }));
  kernel.challenge(send('task-a', 'attempt-1', 'CHALLENGE', 'adversary', { findingId: 'finding-1', finding: 'Check an edge case before commit.' }));
  assert.throws(() => kernel.commit(send('task-a', 'attempt-1', 'COMMIT', 'coordinator', { idempotencyKey: 'side-effect-a' })), /independent VERIFIED/);
  kernel.resolveChallenge(send('task-a', 'attempt-1', 'CHALLENGE_RESOLUTION', 'verifier', {
    findingId: 'finding-1', resolution: 'RESOLVED', evidenceHash: sha256({ test: 'edge-case-pass' })
  }));
  kernel.attest(send('task-a', 'attempt-1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash }));
  kernel.commit(send('task-a', 'attempt-1', 'COMMIT', 'coordinator', { idempotencyKey: 'side-effect-a' }));
  assert.equal(kernel.snapshot().state.tasks['task-a'].attempts['attempt-1'].status, 'COMMITTED');
  assert.equal(kernel.verify().valid, true);
});

test('generator cannot attest, verifier cannot commit, and unresolved challenges block commit', t => {
  const { kernel, send } = fixture(t);
  const payload = { result: 7 };
  kernel.propose(send('task-b', 'a1', 'PROPOSAL', 'generator', payload));
  assert.throws(() => kernel.attest(send('task-b', 'a1', 'ATTESTATION', 'generator', { decision: 'ACCEPT', evidenceHash: sha256(payload) })), /kind\/actor mismatch/);
  kernel.attest(send('task-b', 'a1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash: sha256(payload) }));
  kernel.challenge(send('task-b', 'a1', 'CHALLENGE', 'adversary', { finding: 'Unresolved finding' }));
  assert.throws(() => kernel.attest(send('task-b', 'a1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash: sha256(payload) })), /unresolved adversarial challenge/);
  assert.throws(() => kernel.commit(send('task-b', 'a1', 'COMMIT', 'verifier', { idempotencyKey: 'k' })), /kind\/actor mismatch/);
});

test('commit requires committed dependencies and unique idempotency keys', t => {
  const { kernel, send } = fixture(t);
  const parent = { result: 'parent' };
  kernel.propose(send('parent', 'p1', 'PROPOSAL', 'generator', parent));
  kernel.attest(send('parent', 'p1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash: sha256(parent) }));
  const child = { result: 'child' };
  kernel.propose(send('child', 'c1', 'PROPOSAL', 'generator', child, ['parent']));
  kernel.attest(send('child', 'c1', 'ATTESTATION', 'verifier', { decision: 'ACCEPT', evidenceHash: sha256(child) }));
  assert.throws(() => kernel.commit(send('child', 'c1', 'COMMIT', 'coordinator', { idempotencyKey: 'child-key' })), /uncommitted dependency/);
  kernel.commit(send('parent', 'p1', 'COMMIT', 'coordinator', { idempotencyKey: 'shared-key' }));
  assert.throws(() => kernel.commit(send('child', 'c1', 'COMMIT', 'coordinator', { idempotencyKey: 'shared-key' })), /duplicate external side-effect/);
  kernel.commit(send('child', 'c1', 'COMMIT', 'coordinator', { idempotencyKey: 'child-key' }));
  assert.equal(kernel.snapshot().state.tasks.child.attempts.c1.status, 'COMMITTED');
});

test('recovery creates a new attempt and preserves the interrupted attempt', t => {
  const { kernel, send } = fixture(t);
  kernel.propose(send('task-r', 'attempt-old', 'PROPOSAL', 'generator', { work: 1 }));
  kernel.interrupt(send('task-r', 'attempt-old', 'INTERRUPT', 'coordinator', { reason: 'worker restart' }));
  assert.throws(() => kernel.recover(send('task-r', 'attempt-old', 'RECOVER', 'coordinator', { fromAttemptId: 'attempt-old' })), /new attemptId/);
  kernel.recover(send('task-r', 'attempt-new', 'RECOVER', 'coordinator', { fromAttemptId: 'attempt-old' }));
  kernel.propose(send('task-r', 'attempt-new', 'PROPOSAL', 'generator', { work: 2 }));
  const state = kernel.snapshot().state.tasks['task-r'];
  assert.equal(state.attempts['attempt-old'].status, 'INTERRUPTED');
  assert.equal(state.attempts['attempt-new'].status, 'PROPOSED');
  assert.equal(state.attempts['attempt-new'].recoveredFrom, 'attempt-old');
});

test('reopening restores state, logical clock, packet deduplication, and hash-chain integrity', t => {
  const { kernel, ledgerPath, send } = fixture(t);
  const proposal = send('task-p', 'a1', 'PROPOSAL', 'generator', { value: 'durable' });
  kernel.propose(proposal);
  const before = kernel.snapshot();
  const reopened = new CoordinationKernel({ ledgerPath, authorizePacket: packet => ({ principalId: 'fixture:' + packet.actor }) });
  assert.deepEqual(reopened.snapshot(), before);
  assert.throws(() => reopened.propose(proposal), /duplicate packetId/);
  assert.throws(() => reopened.propose(createPacket({
    packetId: 'stale', taskId: 'other', attemptId: 'a1', kind: 'PROPOSAL', actor: 'generator',
    logicalTick: 1, payload: { value: 'stale' }
  })), /stale logical tick/);
  assert.equal(reopened.verify().eventCount, 1);
});

test('tampered ledger fails closed', t => {
  const { kernel, ledgerPath, send } = fixture(t);
  kernel.propose(send('task-t', 'a1', 'PROPOSAL', 'generator', { value: 'original' }));
  const original = fs.readFileSync(ledgerPath, 'utf8');
  fs.writeFileSync(ledgerPath, original.replace('original', 'tampered'));
  assert.throws(() => verifyLedgerText(fs.readFileSync(ledgerPath, 'utf8')), /hash mismatch/);
  assert.throws(() => new CoordinationKernel({ ledgerPath, authorizePacket: packet => ({ principalId: 'fixture:' + packet.actor }) }), /hash mismatch/);
});

test('failed verification cannot be committed and can only recover into a fresh attempt', t => {
  const { kernel, send } = fixture(t);
  const payload = { result: 'unsafe' };
  kernel.propose(send('task-f', 'a1', 'PROPOSAL', 'generator', payload));
  kernel.attest(send('task-f', 'a1', 'ATTESTATION', 'verifier', { decision: 'REJECT', evidenceHash: sha256(payload) }));
  assert.throws(() => kernel.commit(send('task-f', 'a1', 'COMMIT', 'coordinator', { idempotencyKey: 'f' })), /independent VERIFIED/);
  kernel.recover(send('task-f', 'a2', 'RECOVER', 'coordinator', { fromAttemptId: 'a1' }));
  kernel.propose(send('task-f', 'a2', 'PROPOSAL', 'generator', { result: 'revised' }));
  assert.equal(kernel.snapshot().state.tasks['task-f'].attempts.a1.status, 'FAILED');
  assert.equal(kernel.snapshot().state.tasks['task-f'].attempts.a2.status, 'PROPOSED');
});
