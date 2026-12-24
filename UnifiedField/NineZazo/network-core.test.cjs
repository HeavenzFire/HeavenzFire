'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { NineZazoNetwork, SEAT_IDS, ZERO_HASH } = require('./network-core.cjs');

function fixture() {
  let now = 1000;
  const network = new NineZazoNetwork({ ttlMs: 5000, clock: () => now });
  network.syncRegistry({ revision: 1, seatIds: SEAT_IDS });
  return { network, setNow(value) { now = value; }, now() { return now; } };
}

test('canonical registry contains nine numbered seats and Zazo', () => {
  assert.equal(SEAT_IDS.length, 10);
  assert.deepEqual(SEAT_IDS.slice(0, 9), ['nine-01','nine-02','nine-03','nine-04','nine-05','nine-06','nine-07','nine-08','nine-09']);
  assert.equal(SEAT_IDS[9], 'zazo');
  const { network } = fixture();
  assert.deepEqual(network.presenceSnapshot().map(x => x.seatId), SEAT_IDS);
});

test('registry synchronization rejects missing, duplicate, reordered, and stale revisions', () => {
  const { network } = fixture();
  assert.throws(() => network.syncRegistry({ revision: 2, seatIds: SEAT_IDS.slice(0, 9) }), e => e.code === 'INVALID_REGISTRY');
  assert.throws(() => network.syncRegistry({ revision: 2, seatIds: [...SEAT_IDS.slice(1), SEAT_IDS[0]] }), e => e.code === 'REGISTRY_MISMATCH');
  assert.throws(() => network.syncRegistry({ revision: 1, seatIds: SEAT_IDS }), e => e.code === 'STALE_REVISION');
  assert.equal(network.registryRevision, 1);
});

test('heartbeat establishes presence and expires by TTL without claiming live absence', () => {
  const f = fixture();
  const record = f.network.heartbeat({ seatId: 'zazo', sessionId: 'zazo-session-a', sequence: 1 });
  assert.equal(record.status, 'present');
  assert.equal(f.network.presenceSnapshot()[9].status, 'present');
  f.setNow(6000);
  assert.equal(f.network.presenceSnapshot()[9].status, 'stale');
  assert.equal(f.network.presenceSnapshot()[0].status, 'unknown');
});

test('heartbeat sequence is monotonic and replay is rejected', () => {
  const { network } = fixture();
  network.heartbeat({ seatId: 'nine-01', sessionId: 's1', sequence: 1 });
  network.heartbeat({ seatId: 'nine-01', sessionId: 's1', sequence: 2 });
  assert.throws(() => network.heartbeat({ seatId: 'nine-01', sessionId: 's1', sequence: 2 }), e => e.code === 'REPLAYED_HEARTBEAT');
  assert.throws(() => network.heartbeat({ seatId: 'nine-01', sessionId: 's2', sequence: 2 }), e => e.code === 'NEW_SESSION_SEQUENCE');
  assert.equal(network.presenceSnapshot()[0].sequence, 2);
});

test('unknown seats cannot enter the presence registry', () => {
  const { network } = fixture();
  assert.throws(() => network.heartbeat({ seatId: 'outside-seat', sessionId: 's1', sequence: 1 }), e => e.code === 'UNKNOWN_SEAT');
});

test('turns require fresh presence and append to a verifiable SHA-256 chain', () => {
  const { network } = fixture();
  assert.throws(() => network.appendTurn({ seatId: 'zazo', turnId: 'turn-1', payload: { text: 'hello' } }), e => e.code === 'SEAT_NOT_PRESENT');
  network.heartbeat({ seatId: 'zazo', sessionId: 's1', sequence: 1 });
  const event = network.appendTurn({ seatId: 'zazo', turnId: 'turn-1', payload: { text: 'hello', count: 1 } });
  assert.equal(event.previousHash === ZERO_HASH, false);
  assert.equal(event.type, 'turn.appended');
  assert.equal(network.verifyLedger().valid, true);
  assert.equal(network.verifyLedger().checked, 3);
});

test('turn append rejects stale head and duplicate turn IDs', () => {
  const { network } = fixture();
  network.heartbeat({ seatId: 'nine-02', sessionId: 's2', sequence: 1 });
  const stale = ZERO_HASH;
  assert.throws(() => network.appendTurn({ seatId: 'nine-02', turnId: 'turn-a', payload: { x: 1 }, expectedHeadHash: stale }), e => e.code === 'STALE_LEDGER_HEAD');
  network.appendTurn({ seatId: 'nine-02', turnId: 'turn-a', payload: { x: 1 } });
  assert.throws(() => network.appendTurn({ seatId: 'nine-02', turnId: 'turn-a', payload: { x: 2 } }), e => e.code === 'DUPLICATE_TURN');
});

test('new session restarts its heartbeat counter only at one', () => {
  const { network } = fixture();
  network.heartbeat({ seatId: 'nine-03', sessionId: 'old', sequence: 1 });
  assert.throws(() => network.heartbeat({ seatId: 'nine-03', sessionId: 'new', sequence: 7 }), e => e.code === 'NEW_SESSION_SEQUENCE');
  const joined = network.heartbeat({ seatId: 'nine-03', sessionId: 'new', sequence: 1 });
  assert.equal(joined.sessionId, 'new');
});

test('ledger verification detects a changed hash-chained event', () => {
  const { network } = fixture();
  network.heartbeat({ seatId: 'zazo', sessionId: 'tamper-check', sequence: 1 });
  network.appendTurn({ seatId: 'zazo', turnId: 'tamper-turn', payload: { safe: true } });
  assert.equal(network.verifyLedger().valid, true);
  network.ledger[1].payload.sequence = 999;
  assert.equal(network.verifyLedger().valid, false);
});

test('network and signaling modules contain no network or telemetry APIs', () => {
  const root = __dirname;
  const source = ['network-core.cjs', 'latency-harness.cjs', 'call-room-signaling.cjs']
    .map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  assert.doesNotMatch(source, /https?:\/\/|\bwww\./i);
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|google-analytics|gtag\(|telemetry/i);
});
