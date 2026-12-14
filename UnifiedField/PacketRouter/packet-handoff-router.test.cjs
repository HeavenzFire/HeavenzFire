'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createHandoffRouter
} = require('./packet-handoff-router.cjs');
const {
  generateEd25519KeyPair, createSignedPacket, InMemoryChainStore
} = require('../QuantumLab/signed-packet-auth.cjs');

function fixture() {
  const pair = generateEd25519KeyPair();
  const keyring = {
    [JSON.stringify(['builder-1', 'key-1'])]: {
      publicKey: pair.publicKey, revoked: false, chainId: 'legion', epoch: 0
    }
  };
  const store = new InMemoryChainStore();
  let seq = 0, previous = null;
  const now = 1800000000000;
  function packet(overrides = {}) {
    seq += 1;
    const event = {
      protocol: 'heavenzfire.event.v1',
      event_id: 'event-' + seq,
      event_type: 'task.proposed',
      occurred_at: now,
      source_id: 'builder-1',
      destination_id: 'tester-1',
      correlation_id: 'run-1',
      causation_id: null,
      evidence_refs: ['sha256:' + 'a'.repeat(64)],
      body: { task_id: 'task-' + seq, summary: 'review this handoff' },
      ...overrides
    };
    const result = createSignedPacket({
      chainId: 'legion', epoch: 0, senderId: 'builder-1', keyId: 'key-1',
      seq, prevHash: previous, packetType: 'TASK_PROPOSAL', payload: { event },
      issuedAt: now, privateKey: pair.privateKey
    });
    previous = result.packet_hash;
    return result;
  }
  const router = createHandoffRouter({
    keyring, store, knownAgents: ['builder-1', 'tester-1', 'adversary-1'],
    routes: { 'task.proposed': ['tester-1', 'adversary-1'] },
    now: () => now
  });
  return { packet, router, store };
}

test('routes a valid signed event to an allowlisted destination as a decision only', async () => {
  const { packet, router } = fixture();
  const result = await router.route(packet());
  assert.equal(result.ok, true);
  assert.equal(result.status, 'route_decided');
  assert.equal(result.protocol, 'heavenzfire.packet.v1');
  assert.equal(result.destination_id, 'tester-1');
  assert.equal(result.dispatch_authorized, false);
});

test('rejects unallowlisted destination after consuming authenticated packet sequence', async () => {
  const { packet, router } = fixture();
  const result = await router.route(packet({ destination_id: 'builder-1' }));
  assert.deepEqual(result, { ok: false, status: 'rejected', reason: 'route_not_allowlisted' });
});

test('rejects an event whose claimed source differs from signed sender', async () => {
  const { packet, router } = fixture();
  const result = await router.route(packet({ source_id: 'adversary-1' }));
  assert.equal(result.reason, 'event_source_sender_mismatch');
});

test('rejects unknown evidence-reference formats', async () => {
  const { packet, router } = fixture();
  const result = await router.route(packet({ evidence_refs: ['file://untrusted/path'] }));
  assert.equal(result.reason, 'evidence_refs_invalid');
});

test('rejects duplicate packet replay', async () => {
  const { packet, router } = fixture();
  const signed = packet();
  assert.equal((await router.route(signed)).ok, true);
  const replay = await router.route(signed);
  assert.equal(replay.ok, false);
  assert.match(replay.reason, /replay_rollback_or_fork_detected/);
});

test('fails closed on malformed route configuration', () => {
  assert.throws(() => createHandoffRouter({
    keyring: {}, store: new InMemoryChainStore(), knownAgents: ['builder-1'],
    routes: { 'task.proposed': ['unknown-agent'] }
  }), /route_table_entry_invalid/);
});
