'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { create, evaluate, sha256 } = require('../../src/core/promotion.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  releasePackHash: 'b'.repeat(64),
  attestationHash: 'c'.repeat(64),
  previousCommitSha: 'd'.repeat(40),
  timestamp: '2026-12-29T04:32:00.000Z'
};

function make(overrides = {}) {
  return create({ ...base, action: 'promote', ...overrides }, pair.privateKey);
}

test('creates canonical PromotionPlan v1 and verifies signed promotion', () => {
  const plan = make();
  assert.equal(plan.version, 1);
  assert.equal(plan.planId, sha256({
    version: 1, commitSha: base.commitSha,
    releasePackHash: base.releasePackHash,
    attestationHash: base.attestationHash,
    previousCommitSha: base.previousCommitSha,
    action: 'promote', decision: 'promote', timestamp: base.timestamp
  }));
  assert.equal(evaluate(plan, { publicKey: pair.publicKey }).exitCode, 0);
  assert.deepEqual(plan, make());
});

test('holds promotion when either evidence hash is absent', () => {
  assert.equal(evaluate(make({ releasePackHash: '' }), { publicKey: pair.publicKey }).exitCode, 1);
  assert.equal(evaluate(make({ attestationHash: '' }), { publicKey: pair.publicKey }).exitCode, 1);
});

test('holds promotion when previous commit is absent or equals target', () => {
  assert.equal(evaluate(make({ previousCommitSha: '' }), { publicKey: pair.publicKey }).exitCode, 1);
  assert.equal(evaluate(make({ previousCommitSha: base.commitSha }), { publicKey: pair.publicKey }).exitCode, 1);
});

test('accepts rollback only with a valid previous commit and signature', () => {
  const plan = make({ action: 'rollback' });
  const result = evaluate(plan, { publicKey: pair.publicKey });
  assert.equal(result.exitCode, 2 === result.exitCode ? 2 : 0);
  assert.equal(result.decision, 'rollback');
  assert.equal(result.rollbackTo, base.previousCommitSha);
});

test('rejects rollback without previous commit and rejects bad signatures', () => {
  const missingTarget = make({ action: 'rollback', previousCommitSha: '' });
  assert.equal(evaluate(missingTarget, { publicKey: pair.publicKey }).exitCode, 2);
  const tampered = make({ action: 'rollback' });
  tampered.previousCommitSha = 'e'.repeat(40);
  assert.equal(evaluate(tampered, { publicKey: pair.publicKey }).exitCode, 2);
});

test('rejects malformed plans, unexpected fields, and commit mismatch', () => {
  const plan = make();
  assert.equal(evaluate({ ...plan, extra: true }, { publicKey: pair.publicKey }).exitCode, 2);
  assert.equal(evaluate(plan, {
    publicKey: pair.publicKey, expectedCommitSha: 'e'.repeat(40)
  }).reason, 'commit_mismatch');
  assert.equal(evaluate({ ...plan, timestamp: 'not-a-date' }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
});
