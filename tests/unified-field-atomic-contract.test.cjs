'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../src/unified-field/atomic-contract.cjs');
const keys = {
  gen: { role: U.ROLES.GENERATOR, secret: 'g'.repeat(48) },
  ver: { role: U.ROLES.VERIFIER, secret: 'v'.repeat(48) },
  adv: { role: U.ROLES.ADVERSARY, secret: 'a'.repeat(48) },
  coord: { role: U.ROLES.COORDINATOR, secret: 'c'.repeat(48) },
  adv2: { role: U.ROLES.ADVERSARY, secret: 'b'.repeat(48) }
};
function fixture(verdict = U.VERDICTS.ACCEPT, advVerdict = U.VERDICTS.CLEAR) {
  const clock = U.createLogicalClock(10);
  const packet = U.createPacket({ actorId: 'gen', taskId: 'task-1', sequence: 1, previousPacketHash: U.ZERO,
    payload: { fromState: 'UNINITIALIZED', toState: 'READY', stateVersion: 1 }, evidenceRefs: ['ci://run/42', 'artifact://manifest'] }, { keys, clock });
  const verifier = U.createAttestation(packet, { actorId: 'ver', role: U.ROLES.VERIFIER, verdict, evidenceRefs: ['review://independent'] }, { keys });
  const advInput = { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: advVerdict, evidenceRefs: ['challenge://scan'] };
  if (advVerdict === U.VERDICTS.CHALLENGE) advInput.challengeRef = 'counterexample://1';
  const adversary = U.createAttestation(packet, advInput, { keys });
  return { packet, verifier, adversary };
}
test('logical clock is monotonic and merges remote causal time', () => {
  const c = U.createLogicalClock(4);
  assert.equal(c.tick(), 5); assert.equal(c.tick(19), 20); assert.equal(c.tick(2), 21);
  assert.throws(() => c.tick(-1), /CLOCK_RECEIVED_INVALID/);
});
test('packet is deterministic, payload-bound, and authenticated', () => {
  const f = fixture();
  assert.equal(U.verifyPacket(f.packet, keys), true);
  assert.equal(f.packet.logicalTime, 11);
  assert.equal(U.verifyPacket({ ...f.packet, payload: { fromState: 'UNINITIALIZED', toState: 'CORRUPT', stateVersion: 1 } }, keys), false);
  assert.equal(U.verifyPacket({ ...f.packet, actorId: 'ver' }, keys), false);
});
test('generator cannot forge another role or omit evidence', () => {
  assert.throws(() => U.createPacket({ actorId: 'ver', taskId: 'x', sequence: 1, previousPacketHash: U.ZERO, payload: {}, evidenceRefs: ['x'] }, { keys, clock: U.createLogicalClock() }), /ACTOR_KEY_OR_ROLE_INVALID/);
  assert.throws(() => U.createPacket({ actorId: 'gen', taskId: 'x', sequence: 1, previousPacketHash: U.ZERO, payload: {}, evidenceRefs: [] }, { keys, clock: U.createLogicalClock() }), /PACKET_FIELDS_INVALID/);
});
test('independent verifier and adversary attest exact packet', () => {
  const f = fixture();
  assert.equal(U.verifyAttestation(f.packet, f.verifier, keys, U.ROLES.VERIFIER), true);
  assert.equal(U.verifyAttestation(f.packet, f.adversary, keys, U.ROLES.ADVERSARY), true);
  assert.equal(U.verifyAttestation(f.packet, { ...f.verifier, verdict: U.VERDICTS.REJECT }, keys, U.ROLES.VERIFIER), false);
});
test('coordinator alone appends one complete atomic commit record', () => {
  const f = fixture(), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  const r = c.commit(f);
  assert.equal(r.sequence, 1); assert.equal(r.event, U.STATES.COMMITTED);
  assert.equal(c.verify().valid, true); assert.equal(c.verify().count, 1);
  assert.equal(typeof r.coordinatorSignature, 'string');
  assert.equal(U.verifyLedger(c.inspect(), keys).valid, true);
  assert.equal(U.verifyLedger(c.inspect(), { ...keys, coord: { role: U.ROLES.COORDINATOR, secret: 'z'.repeat(48) } }).reason, 'COORDINATOR_SIGNATURE_INVALID');
  assert.equal(c.commit(f).recordHash, r.recordHash);
  assert.equal(c.inspect().length, 1);
});
test('verifier rejection and abstention both fail closed', () => {
  for (const verdict of [U.VERDICTS.REJECT, U.VERDICTS.ABSTAIN]) {
    const f = fixture(verdict), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
    assert.throws(() => c.commit(f), /VERIFIER_DID_NOT_ACCEPT/);
    assert.equal(c.inspect().length, 0);
  }
});
test('adversary challenge blocks commit and requires a counterexample reference', () => {
  const f = fixture(U.VERDICTS.ACCEPT, U.VERDICTS.CHALLENGE), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  assert.throws(() => c.commit(f), /ADVERSARY_CHALLENGE_BLOCKS_COMMIT/);
  assert.equal(c.inspect().length, 0);
  const packet = f.packet;
  assert.throws(() => U.createAttestation(packet, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CHALLENGE, evidenceRefs: ['x'] }, { keys }), /CHALLENGE_EVIDENCE_REQUIRED/);
});
test('same actor cannot occupy verifier and adversary seats', () => {
  const f = fixture(), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  const advAsVerifier = U.createAttestation(f.packet, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CLEAR, evidenceRefs: ['x'] }, { keys });
  assert.throws(() => c.commit({ ...f, verifier: advAsVerifier }), /VERIFIER_ATTESTATION_INVALID/);
});
test('packet sequence and previous-hash link are required', () => {
  assert.throws(() => U.createPacket({ actorId: 'gen', taskId: 'x', sequence: 0, previousPacketHash: U.ZERO, payload: {}, evidenceRefs: ['x'] }, { keys, clock: U.createLogicalClock() }), /PACKET_FIELDS_INVALID/);
});
test('ledger detects altered records and preserves append-only sequence', () => {
  const f = fixture(), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  c.commit(f); const records = c.inspect();
  assert.equal(U.verifyLedger(records).valid, true);
  assert.equal(U.verifyLedger([{ ...records[0], event: 'FORGED' }]).valid, false);
  assert.equal(U.verifyLedger([{ ...records[0], sequence: 9 }]).valid, false);
});
test('coordinator identity must have coordinator role and key', () => {
  assert.throws(() => U.createCoordinator({ keys, coordinatorId: 'gen' }), /ACTOR_KEY_OR_ROLE_INVALID/);
});

test('coordinator rejects stale packet replay and non-contiguous state transitions', () => {
  const first = fixture(), c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  c.commit(first);
  const badSequence = U.createPacket({ actorId: 'gen', taskId: 'task-1', sequence: 3, previousPacketHash: first.packet.packetHash,
    payload: { fromState: 'READY', toState: 'DONE', stateVersion: 2 }, evidenceRefs: ['ci://run/43'] }, { keys, clock: U.createLogicalClock(11) });
  const badVerifier = U.createAttestation(badSequence, { actorId: 'ver', role: U.ROLES.VERIFIER, verdict: U.VERDICTS.ACCEPT, evidenceRefs: ['review://2'] }, { keys });
  const badAdversary = U.createAttestation(badSequence, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CLEAR, evidenceRefs: ['scan://2'] }, { keys });
  assert.throws(() => c.commit({ packet: badSequence, verifier: badVerifier, adversary: badAdversary }), /STALE_OR_ILLEGAL_TRANSITION/);
  const staleClock = U.createPacket({ actorId: 'gen', taskId: 'task-1', sequence: 2, previousPacketHash: first.packet.packetHash,
    payload: { fromState: 'READY', toState: 'DONE', stateVersion: 2 }, evidenceRefs: ['ci://run/stale'] }, { keys, clock: U.createLogicalClock(10) });
  const staleVerifier = U.createAttestation(staleClock, { actorId: 'ver', role: U.ROLES.VERIFIER, verdict: U.VERDICTS.ACCEPT, evidenceRefs: ['review://stale'] }, { keys });
  const staleAdversary = U.createAttestation(staleClock, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CLEAR, evidenceRefs: ['scan://stale'] }, { keys });
  assert.throws(() => c.commit({ packet: staleClock, verifier: staleVerifier, adversary: staleAdversary }), /STALE_OR_ILLEGAL_TRANSITION/);
  const goodNext = U.createPacket({ actorId: 'gen', taskId: 'task-1', sequence: 2, previousPacketHash: first.packet.packetHash,
    payload: { fromState: 'READY', toState: 'DONE', stateVersion: 2 }, evidenceRefs: ['ci://run/44'] }, { keys, clock: U.createLogicalClock(11) });
  const goodVerifier = U.createAttestation(goodNext, { actorId: 'ver', role: U.ROLES.VERIFIER, verdict: U.VERDICTS.ACCEPT, evidenceRefs: ['review://3'] }, { keys });
  const goodAdversary = U.createAttestation(goodNext, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CLEAR, evidenceRefs: ['scan://3'] }, { keys });
  assert.equal(c.commit({ packet: goodNext, verifier: goodVerifier, adversary: goodAdversary }).sequence, 2);
});
test('first state transition must start from UNINITIALIZED at version one', () => {
  const p = U.createPacket({ actorId: 'gen', taskId: 'fresh', sequence: 1, previousPacketHash: U.ZERO,
    payload: { fromState: 'READY', toState: 'DONE', stateVersion: 2 }, evidenceRefs: ['ci://run/1'] }, { keys, clock: U.createLogicalClock() });
  const v = U.createAttestation(p, { actorId: 'ver', role: U.ROLES.VERIFIER, verdict: U.VERDICTS.ACCEPT, evidenceRefs: ['review://1'] }, { keys });
  const a = U.createAttestation(p, { actorId: 'adv', role: U.ROLES.ADVERSARY, verdict: U.VERDICTS.CLEAR, evidenceRefs: ['scan://1'] }, { keys });
  const c = U.createCoordinator({ keys, coordinatorId: 'coord' });
  assert.throws(() => c.commit({ packet: p, verifier: v, adversary: a }), /INITIAL_TRANSITION_INVALID/);
});
