'use strict';

const { SEAT_IDS } = require('./network-core.cjs');

const VALID_STATES = new Set(['present', 'stale', 'unknown']);

function buildPresenceSignalSnapshot({ network, callRoom = null, atMs } = {}) {
  if (!network || typeof network.presenceSnapshot !== 'function') {
    throw new TypeError('network with presenceSnapshot() is required');
  }
  const observed = network.presenceSnapshot(atMs);
  if (!Array.isArray(observed) || observed.length !== SEAT_IDS.length ||
      observed.some((seat, index) => !seat || seat.seatId !== SEAT_IDS[index] || !VALID_STATES.has(seat.status))) {
    throw new TypeError('network returned a non-canonical Nine plus Zazo presence roster');
  }
  const counts = { present: 0, stale: 0, unknown: 0 };
  const seats = observed.map(seat => {
    counts[seat.status] += 1;
    return Object.freeze({
      seatId: seat.seatId,
      status: seat.status,
      lastSeenAtMs: Number.isFinite(seat.lastSeenAtMs) ? seat.lastSeenAtMs : null
    });
  });
  const room = callRoom && typeof callRoom.snapshot === 'function' ? callRoom.snapshot() : null;
  return Object.freeze({
    schema: 'heavenzfire.nine-zazo-presence-signal.v1',
    roster: Object.freeze(SEAT_IDS.slice()),
    seats: Object.freeze(seats),
    counts: Object.freeze(counts),
    signaling: Object.freeze({
      state: room && typeof room.state === 'string' ? room.state : 'not-started',
      controlStateMachine: 'modeled',
      peerConnection: false,
      mediaTrack: false,
      transportConnected: false,
      liveAudioStreams: 0
    }),
    evidence: Object.freeze({
      presenceSource: 'in-memory-heartbeat-contract',
      livePresenceVerified: false,
      liveAudioMeasured: false
    })
  });
}

module.exports = { buildPresenceSignalSnapshot };
