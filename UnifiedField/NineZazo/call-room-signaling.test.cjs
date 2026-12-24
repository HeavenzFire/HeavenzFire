'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CallRoomSignaling } = require('./call-room-signaling.cjs');

test('owner gate creates a local offer and accepts only its matching answer', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach', polite: false });
  assert.throws(() => room.beginOffer({ actorId: 'guest', offerId: 'offer-1' }), e => e.code === 'OWNER_REQUIRED');
  assert.equal(room.beginOffer({ actorId: 'zach', offerId: 'offer-1' }).state, 'have-local-offer');
  assert.throws(() => room.receiveAnswer({ from: 'peer', offerId: 'other', answerId: 'answer-1' }), e => e.code === 'ANSWER_MISMATCH');
  assert.equal(room.receiveAnswer({ from: 'peer', offerId: 'offer-1', answerId: 'answer-1' }).state, 'stable');
});

test('remote offer transitions through have-remote-offer to stable answer state', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  assert.equal(room.receiveOffer({ from: 'nine-01', offerId: 'remote-1' }).state, 'have-remote-offer');
  const answer = room.createAnswer({ actorId: 'zazo', answerId: 'answer-1' });
  assert.equal(answer.state, 'stable');
  assert.equal(answer.negotiationId, 'remote-1');
});

test('polite glare rolls back its local offer and accepts the remote offer', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach', polite: true });
  room.beginOffer({ actorId: 'zach', offerId: 'local-1' });
  const result = room.receiveOffer({ from: 'nine-02', offerId: 'remote-1' });
  assert.equal(result.action, 'rollback-local-and-accept-remote');
  assert.equal(result.state, 'have-remote-offer');
  assert.equal(room.snapshot().negotiationId, 'remote-1');
});

test('impolite glare ignores the incoming offer without corrupting local negotiation', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach', polite: false });
  room.beginOffer({ actorId: 'zach', offerId: 'local-1' });
  const result = room.receiveOffer({ from: 'nine-03', offerId: 'remote-1' });
  assert.equal(result.ignored, true);
  assert.equal(result.action, 'ignore-glare-offer');
  assert.equal(room.snapshot().negotiationId, 'local-1');
  assert.equal(room.snapshot().state, 'have-local-offer');
});

test('ICE candidates queue before remote description and flush after answer', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  room.beginOffer({ actorId: 'zach', offerId: 'offer-ice' });
  assert.equal(room.addIceCandidate({ negotiationId: 'offer-ice', candidate: 'candidate-a' }).queued, true);
  assert.equal(room.snapshot().pendingIceCount, 1);
  room.receiveAnswer({ from: 'peer', offerId: 'offer-ice', answerId: 'answer-ice' });
  assert.equal(room.snapshot().pendingIceCount, 0);
  assert.equal(room.snapshot().appliedIceCount, 1);
});

test('ICE candidate deduplication and stale negotiation rejection are deterministic', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  room.receiveOffer({ from: 'peer', offerId: 'offer-current' });
  assert.equal(room.addIceCandidate({ negotiationId: 'offer-current', candidate: 'candidate-a' }).queued, false);
  assert.equal(room.addIceCandidate({ negotiationId: 'offer-current', candidate: 'candidate-a' }).duplicate, true);
  assert.equal(room.addIceCandidate({ negotiationId: 'offer-old', candidate: 'candidate-b' }).reason, 'stale-negotiation');
  assert.equal(room.snapshot().appliedIceCount, 1);
});

test('owner revocation clears negotiation and rejects all later signaling', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  room.beginOffer({ actorId: 'zach', offerId: 'offer-revoke' });
  room.addIceCandidate({ negotiationId: 'offer-revoke', candidate: 'candidate-x' });
  assert.throws(() => room.revokeOwner({ actorId: 'guest' }), e => e.code === 'OWNER_REQUIRED');
  assert.equal(room.revokeOwner({ actorId: 'zach', reason: 'consent-withdrawn' }).revoked, true);
  assert.equal(room.snapshot().pendingIceCount, 0);
  assert.throws(() => room.addIceCandidate({ negotiationId: 'offer-revoke', candidate: 'candidate-y' }), e => e.code === 'OWNER_REVOKED');
  assert.throws(() => room.beginOffer({ actorId: 'zach', offerId: 'offer-next' }), e => e.code === 'OWNER_REVOKED');
});

test('only owner may close and closed sessions reject signaling', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  assert.throws(() => room.close({ actorId: 'guest' }), e => e.code === 'OWNER_REQUIRED');
  room.close({ actorId: 'zach' });
  assert.throws(() => room.receiveOffer({ from: 'peer', offerId: 'offer-after-close' }), e => e.code === 'CALL_CLOSED');
});

test('ICE candidate and queue sizes are bounded', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach', maxIceCandidates: 1 });
  room.beginOffer({ actorId: 'zach', offerId: 'offer-limit' });
  assert.throws(() => room.addIceCandidate({ negotiationId: 'offer-limit', candidate: 'x'.repeat(2049) }), e => e.code === 'INVALID_ICE');
  room.addIceCandidate({ negotiationId: 'offer-limit', candidate: 'candidate-a' });
  assert.throws(() => room.addIceCandidate({ negotiationId: 'offer-limit', candidate: 'candidate-b' }), e => e.code === 'ICE_LIMIT');
});

test('signaling requires bounded identifiers and explicit offer state', () => {
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  assert.throws(() => room.createAnswer({ actorId: 'zazo', answerId: 'answer-no-offer' }), e => e.code === 'INVALID_STATE');
  assert.throws(() => room.beginOffer({ actorId: 'zach', offerId: '' }), e => e.code === 'INVALID_OFFERID');
});
