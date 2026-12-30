'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonical, sha256, signVote, evaluate } = require('../../src/core/merge-quorum.js');

const baseSha = 'a'.repeat(40);
const headSha = 'b'.repeat(40);
const pairs = Object.fromEntries(['dot-a', 'dot-b', 'dot-c'].map(id =>
  [id, crypto.generateKeyPairSync('ed25519')]));
const publicKeys = Object.fromEntries(Object.entries(pairs).map(([id, pair]) => [id, pair.publicKey]));
const fixed = {
  quorumId: 'quorum-test-1',
  prNumber: 573,
  baseSha,
  headSha,
  threshold: 0.67,
  timestamp: '2026-12-29T04:20:00.000Z'
};

function make(votes, decision = 'approve', overrides = {}) {
  const quorum = { ...fixed, votes: [], decision, ...overrides };
  quorum.votes = votes.map(([dotId, voteDecision, weight]) =>
    signVote(quorum, { dotId, decision: voteDecision, weight }, pairs[dotId].privateKey));
  return quorum;
}

function run(quorum, expectedBaseSha = baseSha) {
  return evaluate(quorum, { expectedBaseSha, publicKeys });
}

test('canonical JSON sorts nested object keys and SHA-256 is stable', () => {
  assert.equal(canonical({ z: 1, a: { y: 2, b: 3 } }), '{"a":{"b":3,"y":2},"z":1}');
  assert.equal(sha256({ a: 1, b: 2 }), sha256({ b: 2, a: 1 }));
});

test('unique valid Ed25519 votes reaching weighted 0.67 approve', () => {
  const quorum = make([['dot-a', 'approve', 0.67], ['dot-b', 'reject', 0.33]], 'conflict');
  // Mixed approve/reject is deliberately a conflict, never an approval.
  assert.equal(run(quorum).decision, 'conflict');
  const approved = make([['dot-a', 'approve', 0.67], ['dot-b', 'approve', 0.33]]);
  const outcome = run(approved);
  assert.equal(outcome.decision, 'approve');
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.approvalRatio, 1);
});

test('rejects a duplicate dotId even when both signatures are valid', () => {
  const quorum = make([['dot-a', 'approve', 0.5], ['dot-a', 'approve', 0.5]]);
  assert.equal(run(quorum).reason, 'duplicate_or_invalid_voter');
  assert.equal(run(quorum).exitCode, 1);
});

test('rejects a stale base SHA', () => {
  const quorum = make([['dot-a', 'approve', 1]]);
  const outcome = run(quorum, 'c'.repeat(40));
  assert.equal(outcome.reason, 'stale_base');
  assert.equal(outcome.exitCode, 1);
});

test('rejects approval weight below 0.67', () => {
  const quorum = make([['dot-a', 'approve', 0.66], ['dot-b', 'reject', 0.34]], 'conflict');
  const outcome = run(quorum);
  assert.equal(outcome.reason, 'conflicting_votes');
  assert.equal(outcome.exitCode, 2);
  const below = make([['dot-a', 'approve', 0.66]], 'reject');
  assert.equal(run(below).reason, 'insufficient_weight');
});

test('a reject vote prevents approval', () => {
  const quorum = make([['dot-a', 'approve', 0.8], ['dot-b', 'reject', 0.2]], 'conflict');
  assert.equal(run(quorum).decision, 'conflict');
});

test('an explicit conflict vote returns exit 2', () => {
  const quorum = make([['dot-a', 'conflict', 1]], 'conflict');
  assert.equal(run(quorum).exitCode, 2);
});

test('rejects invalid Ed25519 signatures', () => {
  const quorum = make([['dot-a', 'approve', 1]]);
  quorum.votes[0].signature = Buffer.alloc(64, 7).toString('base64');
  assert.equal(run(quorum).reason, 'vote_signature_invalid');
});

test('rejects a declared decision that differs from the computed decision', () => {
  const quorum = make([['dot-a', 'approve', 1]], 'reject');
  assert.equal(run(quorum).decision, 'conflict');
  assert.equal(run(quorum).reason, 'declared_decision_mismatch');
});

test('requires a threshold of at least 0.67', () => {
  const quorum = make([['dot-a', 'approve', 1]], 'approve', { threshold: 0.5 });
  assert.equal(run(quorum).reason, 'quorum_shape_invalid');
});

test('head SHA is bound into every vote signature', () => {
  const quorum = make([['dot-a', 'approve', 1]]);
  quorum.headSha = 'd'.repeat(40);
  assert.equal(run(quorum).reason, 'vote_signature_invalid');
});
