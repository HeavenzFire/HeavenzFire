'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { NineZazoNetwork, SEAT_IDS } = require('./network-core.cjs');
const { CallRoomSignaling } = require('./call-room-signaling.cjs');
const { buildPresenceSignalSnapshot } = require('./presence-signal.cjs');

function fixture() {
  let now = 1000;
  const network = new NineZazoNetwork({ ttlMs: 5000, clock: () => now });
  network.syncRegistry({ revision: 1, seatIds: SEAT_IDS });
  return { network, setNow(value) { now = value; } };
}

test('initial snapshot shows all Nine plus Zazo slots unknown and no live audio', () => {
  const { network } = fixture();
  const snapshot = buildPresenceSignalSnapshot({ network });
  assert.equal(snapshot.roster.length, 10);
  assert.deepEqual(snapshot.counts, { present: 0, stale: 0, unknown: 10 });
  assert.equal(snapshot.signaling.liveAudioStreams, 0);
  assert.equal(snapshot.signaling.peerConnection, false);
  assert.equal(snapshot.evidence.livePresenceVerified, false);
});

test('heartbeats update only in-memory presence and never imply live media', () => {
  const { network } = fixture();
  network.heartbeat({ seatId: 'nine-01', sessionId: 'seat-session', sequence: 1 });
  network.heartbeat({ seatId: 'zazo', sessionId: 'zazo-session', sequence: 1 });
  const snapshot = buildPresenceSignalSnapshot({ network });
  assert.deepEqual(snapshot.counts, { present: 2, stale: 0, unknown: 8 });
  assert.equal(snapshot.signaling.transportConnected, false);
  assert.equal(snapshot.signaling.mediaTrack, false);
  assert.equal(snapshot.signaling.liveAudioStreams, 0);
  assert.equal(snapshot.evidence.presenceSource, 'in-memory-heartbeat-contract');
});

test('expired heartbeat becomes stale rather than proof of absence', () => {
  const f = fixture();
  f.network.heartbeat({ seatId: 'nine-04', sessionId: 'seat-session', sequence: 1 });
  f.setNow(7000);
  const snapshot = buildPresenceSignalSnapshot({ network: f.network });
  assert.deepEqual(snapshot.counts, { present: 0, stale: 1, unknown: 9 });
  assert.equal(snapshot.seats[3].status, 'stale');
});

test('Call Room negotiation state is reported without creating a peer or audio track', () => {
  const { network } = fixture();
  const room = new CallRoomSignaling({ ownerId: 'zach' });
  room.beginOffer({ actorId: 'zach', offerId: 'local-offer' });
  const snapshot = buildPresenceSignalSnapshot({ network, callRoom: room });
  assert.equal(snapshot.signaling.state, 'have-local-offer');
  assert.equal(snapshot.signaling.controlStateMachine, 'modeled');
  assert.equal(snapshot.signaling.peerConnection, false);
  assert.equal(snapshot.signaling.liveAudioStreams, 0);
});

test('rejects a malformed or reordered presence roster', () => {
  assert.throws(() => buildPresenceSignalSnapshot(), /presenceSnapshot/);
  assert.throws(() => buildPresenceSignalSnapshot({ network: { presenceSnapshot: () => [] } }), /non-canonical/);
});

test('presence snapshot module contains no network, media, or telemetry client APIs', () => {
  const source = fs.readFileSync(path.join(__dirname, 'presence-signal.cjs'), 'utf8');
  assert.doesNotMatch(source, /https?:\/\/|\bwww\./i);
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|google-analytics|gtag\(/i);
});

