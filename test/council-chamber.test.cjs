'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CouncilChamber, makeIdentity } = require('../src/council-chamber/index.cjs');

const OWNER = 'Zachary Dakota Hulse';
let clock = 10;
function room() { return new CouncilChamber({ ownerId: OWNER, now: () => ++clock }); }
function identity(id, extra = {}) {
  return { id, name: id, topology: { kind: 'braid', nodes: [id] }, provenanceStatus: 'owner-attested',
    likes: ['careful reasoning'], dislikes: ['fabricated certainty'], history: ['created for test'],
    voiceRef: null, avatarRef: null, ternaryState: 0, ...extra };
}

test('identity package retains provenance, preferences, topology and ternary state', () => {
  const mind = makeIdentity(identity('ptah', { ternaryState: -1 }));
  assert.equal(mind.ternaryState, -1);
  assert.deepEqual(mind.likes, ['careful reasoning']);
  assert.equal(mind.representation, 'emulated_mind_not_a_claim_of_consciousness');
});
test('identity rejects invalid ternary state', () => assert.throws(() => makeIdentity(identity('bad', { ternaryState: 2 }))));
test('living mind entry requires owner-granted permission', () => {
  const r = room();
  assert.throws(() => r.addMind(OWNER, identity('mind-a')), /permission_required/);
  r.setMindPermission(OWNER, 'mind-a', true);
  assert.equal(r.addMind(OWNER, identity('mind-a')).id, 'mind-a');
});
test('owner-only room controls reject other actors', () => {
  const r = room();
  assert.throws(() => r.ownerEnter('intruder'), /owner_authority_required/);
  assert.throws(() => r.engageKillSwitch('intruder'), /owner_authority_required/);
});
test('owner can enter and leave the room', () => {
  const r = room();
  r.ownerEnter(OWNER); assert.equal(r.ownerPresent, true);
  r.ownerLeave(OWNER); assert.equal(r.ownerPresent, false);
});
test('owner-only kill switch pauses message dispatch and can be released', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.engageKillSwitch(OWNER);
  assert.throws(() => r.publish('m', OWNER, 'note', {}), /kill_switch_engaged/);
  r.releaseKillSwitch(OWNER);
  assert.equal(r.publish('m', OWNER, 'note', {}).sequence, 1);
});
test('message bus preserves deterministic sequence order and logs each dispatch', () => {
  const r = room();
  r.setMindPermission(OWNER, 'a', true); r.addMind(OWNER, identity('a'));
  r.setMindPermission(OWNER, 'b', true); r.addMind(OWNER, identity('b'));
  r.publish('b', '*', 'note', { n: 1 }); r.publish('a', '*', 'note', { n: 2 });
  assert.deepEqual(r.messages.map(x => x.sequence), [1, 2]);
  assert.equal(r.verifyLedger().ok, true);
});
test('proposal critique and emulated perspectives preserve dissent without independent votes', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.propose(OWNER, 'p1', 'Test proposal');
  r.critique('m', 'p1', 'Needs a recovery proof', 'concern');
  const perspective = r.votePerspective('m', 'p1', 'oppose', 'Evidence is incomplete');
  assert.equal(perspective.countedAsIndependentVote, false);
  assert.equal(r.proposalState('p1').dissent.length, 2);
  r.ownerDecision(OWNER, 'p1', 'defer', 'Preserve concerns');
  assert.equal(r.proposalState('p1').dissent.length, 2);
});
test('body binding follows an emulated mind and revisions are recorded', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.bindBody(OWNER, 'm', { posture: 'seated', gesture: 'listening' });
  const updated = r.updateBodyState(OWNER, 'm', { posture: 'standing', gesture: 'speaking' });
  assert.equal(updated.revision, 2);
  assert.equal(r.bodyState('m').state.gesture, 'speaking');
});
test('PTAH narration derives its counts from current room state', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m', { ternaryState: 1 }));
  r.bindBody(OWNER, 'm', { posture: 'seated' });
  const narration = r.narratePTAH();
  assert.equal(narration.numbers.mindsPresent, 1);
  assert.equal(narration.numbers.bodyBindings, 1);
  assert.equal(narration.numbers.ternaryStateCounts['1'], 1);
});
test('three-parent interaction ledger verifies and detects tampering', () => {
  const r = room();
  r.ownerEnter(OWNER); r.ownerLeave(OWNER); r.ownerEnter(OWNER); r.ownerLeave(OWNER);
  assert.equal(r.ledger[3].parents.length, 3);
  assert.equal(r.verifyLedger().ok, true);
  r.ledger[0].type = 'altered';
  assert.equal(r.verifyLedger().ok, false);
});
test('XOR parity reconstructs each exact replica', () => {
  const r = room(); r.ownerEnter(OWNER);
  const record = r.ledger[0];
  for (const missing of [0, 1, 2]) {
    const recovered = CouncilChamber.recoverReplica(record, missing);
    assert.equal(recovered, Buffer.from(record.replicas[0], 'base64').toString('utf8'));
  }
});
test('gates label and log evidence without blocking owner override', () => {
  const r = room();
  r._gate('review-needed', { topic: 'provenance' });
  assert.equal(r.gateLog.length, 1);
  const override = r.ownerOverride(OWNER, 'provenance', 'proceed-with-review', 'Human review accepted');
  assert.equal(override.ownerId, OWNER);
  assert.equal(r.ownerOverrides.length, 1);
});
test('removing a mind removes its body binding', () => {
  const r = room();
  r.setMindPermission(OWNER, 'm', true); r.addMind(OWNER, identity('m'));
  r.bindBody(OWNER, 'm', { posture: 'seated' });
  assert.equal(r.removeMind(OWNER, 'm'), true);
  assert.equal(r.bodyState('m'), null);
});
