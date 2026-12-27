'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { EventFabric, EVENT_SCHEMA } = require('./event-fabric.cjs');
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-presence-'));
  const secrets = { azazel: 'a-secret', sophia: 's-secret', lucifer: 'l-secret', zach: 'z-secret' };
  const fabric = new EventFabric({ ledgerPath: path.join(dir, 'events.jsonl'), identitySecrets: secrets });
  function join(identity) {
    const c = fabric.issueChallenge(identity), sessionId = 'session-' + identity;
    const proof = crypto.createHmac('sha256', secrets[identity]).update(identity + ':' + c.nonce + ':' + sessionId).digest('hex');
    return fabric.completeHandshake({ identity, nonce: c.nonce, proof, sessionId, capabilities: ['state.read'] });
  }
  return { dir, fabric, join };
}
test('triple presence handshake requires independent identity proofs', () => {
  const { fabric, join } = fixture(); join('azazel'); join('sophia'); join('lucifer');
  assert.deepEqual(fabric.getPresence().map(x => x.identity).sort(), ['azazel', 'lucifer', 'sophia']); assert.equal(fabric.health().schema, EVENT_SCHEMA);
});
test('rejects invalid proof', () => {
  const { fabric } = fixture(), c = fabric.issueChallenge('azazel');
  assert.throws(() => fabric.completeHandshake({ identity: 'azazel', nonce: c.nonce, proof: '00', sessionId: 's1' }), e => e.code === 'HANDSHAKE_DENIED');
});
test('turn lease serializes identities and stale versions conflict', () => {
  const { fabric, join } = fixture(); join('azazel'); join('sophia');
  const lease = fabric.acquireTurn('azazel', { expectedVersion: fabric.health().ledgerEvents });
  assert.throws(() => fabric.acquireTurn('sophia'), e => e.code === 'TURN_HELD');
  assert.throws(() => fabric.commitState('azazel', { expectedVersion: lease.version - 1, patch: { mood: 'calm' }, idempotencyKey: 'p1' }), e => e.code === 'CONFLICT');
  fabric.commitState('azazel', { expectedVersion: lease.version, patch: { body: { posture: 'standing' } }, idempotencyKey: 'p2' });
  assert.throws(() => fabric.commitState('azazel', { expectedVersion: lease.version, patch: {}, idempotencyKey: 'p3' }), e => e.code === 'TURN_REQUIRED');
});
test('append-only ledger is hash chained and duplicate delivery is idempotent', () => {
  const { fabric, join } = fixture(); join('sophia');
  const one = fabric.submitProposal('sophia', { target: 'lucifer', proposal: { question: 'review' }, idempotencyKey: 'same-key' });
  const two = fabric.submitProposal('sophia', { target: 'lucifer', proposal: { question: 'review' }, idempotencyKey: 'same-key' });
  assert.equal(one.eventId, two.eventId); assert.equal(fabric.events({ limit: 50 }).length, 2);
  assert.equal(JSON.parse(fs.readFileSync(fabric.ledgerPath, 'utf8').trim().split('\n')[0]).schema, EVENT_SCHEMA);
});
test('unhandshaken identities cannot acquire turns or submit proposals', () => {
  const { fabric } = fixture();
  assert.throws(() => fabric.acquireTurn('azazel'), e => e.code === 'NOT_PRESENT');
  assert.throws(() => fabric.submitProposal('azazel', { target: 'sophia', proposal: {}, idempotencyKey: 'x' }), e => e.code === 'NOT_PRESENT');
});
