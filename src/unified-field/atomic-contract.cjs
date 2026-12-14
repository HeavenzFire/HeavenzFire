'use strict';
// HF Unified Field atomic packet/clock/ledger contract v1.
// HMAC keys are injected by the host; this module never creates, stores, or exports secrets.
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const PROTOCOL = 'HF-UF/1';
const ZERO = '0'.repeat(64);
const ROLES = Object.freeze({ GENERATOR: 'generator', VERIFIER: 'verifier', ADVERSARY: 'adversary', COORDINATOR: 'coordinator' });
const VERDICTS = Object.freeze({ ACCEPT: 'ACCEPT', REJECT: 'REJECT', ABSTAIN: 'ABSTAIN', CLEAR: 'CLEAR', CHALLENGE: 'CHALLENGE' });
const STATES = Object.freeze({ PROPOSED: 'PROPOSED', COMMITTED: 'COMMITTED', REJECTED: 'REJECTED', ABSTAINED: 'ABSTAINED' });
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const nonblank = x => typeof x === 'string' && x.trim().length > 0 && x.length <= 512;
function normalize(x, seen = new Set()) {
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
  if (typeof x === 'number') { if (!Number.isFinite(x)) throw new TypeError('NON_FINITE_NUMBER'); return Object.is(x, -0) ? 0 : x; }
  if (typeof x !== 'object') throw new TypeError('UNSUPPORTED_CANONICAL_VALUE');
  if (seen.has(x)) throw new TypeError('CIRCULAR_VALUE');
  seen.add(x);
  let out;
  if (Array.isArray(x)) out = x.map(v => normalize(v, seen));
  else {
    if (!isObj(x)) throw new TypeError('NON_PLAIN_OBJECT');
    out = Object.create(null);
    for (const k of Object.keys(x).sort()) {
      if (['__proto__', 'constructor', 'prototype'].includes(k) || x[k] === undefined) throw new TypeError('UNSAFE_OBJECT_KEY');
      out[k] = normalize(x[k], seen);
    }
  }
  seen.delete(x);
  return out;
}
const canonical = x => JSON.stringify(normalize(x));
const hash = x => createHash('sha256').update(typeof x === 'string' ? x : canonical(x), 'utf8').digest('hex');
function keyFor(keys, actorId, role) {
  const entry = keys && keys[actorId];
  if (!entry || entry.role !== role || typeof entry.secret !== 'string' || entry.secret.length < 32) throw new Error('ACTOR_KEY_OR_ROLE_INVALID');
  return entry.secret;
}
function mac(body, secret) { return createHmac('sha256', secret).update(canonical(body), 'utf8').digest('hex'); }
function verifyMac(body, signature, secret) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = Buffer.from(mac(body, secret), 'hex'), actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function createLogicalClock(initial = 0) {
  if (!Number.isSafeInteger(initial) || initial < 0) throw new RangeError('CLOCK_INITIAL_INVALID');
  let value = initial;
  return Object.freeze({
    read: () => value,
    tick(received = 0) {
      if (!Number.isSafeInteger(received) || received < 0) throw new RangeError('CLOCK_RECEIVED_INVALID');
      value = Math.max(value, received) + 1;
      if (!Number.isSafeInteger(value)) throw new RangeError('CLOCK_OVERFLOW');
      return value;
    }
  });
}
function createPacket(input, { keys, clock }) {
  if (!isObj(input) || !isObj(input.payload) || !nonblank(input.payload.fromState) || !nonblank(input.payload.toState) || !Number.isSafeInteger(input.payload.stateVersion) || input.payload.stateVersion < 1 || !Array.isArray(input.evidenceRefs) || !input.evidenceRefs.length ||
      input.evidenceRefs.some(x => !nonblank(x)) || new Set(input.evidenceRefs).size !== input.evidenceRefs.length ||
      !nonblank(input.taskId) || !nonblank(input.actorId) || !Number.isSafeInteger(input.sequence) || input.sequence < 1 ||
      !/^[a-f0-9]{64}$/.test(input.previousPacketHash || '')) throw new TypeError('PACKET_FIELDS_INVALID');
  const secret = keyFor(keys, input.actorId, ROLES.GENERATOR);
  if (!clock || typeof clock.tick !== 'function') throw new TypeError('LOGICAL_CLOCK_REQUIRED');
  const body = {
    protocol: PROTOCOL, type: 'PROPOSAL', actorId: input.actorId, role: ROLES.GENERATOR,
    taskId: input.taskId, sequence: input.sequence, previousPacketHash: input.previousPacketHash,
    logicalTime: clock.tick(input.receivedLogicalTime || 0), payload: normalize(input.payload),
    payloadHash: hash(input.payload), evidenceRefs: [...input.evidenceRefs]
  };
  return Object.freeze({ ...body, packetHash: hash(body), signature: mac(body, secret) });
}
function verifyPacket(packet, keys) {
  if (!isObj(packet) || packet.protocol !== PROTOCOL || packet.type !== 'PROPOSAL' || packet.role !== ROLES.GENERATOR ||
      !Number.isSafeInteger(packet.logicalTime) || packet.logicalTime < 1 || packet.payloadHash !== hash(packet.payload)) return false;
  const { packetHash, signature, ...body } = packet;
  if (packetHash !== hash(body)) return false;
  try { return verifyMac(body, signature, keyFor(keys, packet.actorId, ROLES.GENERATOR)); } catch { return false; }
}
function createAttestation(packet, input, { keys }) {
  if (!verifyPacket(packet, keys)) throw new Error('PACKET_AUTHENTICATION_FAILED');
  if (!isObj(input) || !nonblank(input.actorId) || !Array.isArray(input.evidenceRefs) || !input.evidenceRefs.length ||
      input.evidenceRefs.some(x => !nonblank(x)) || !Object.values(VERDICTS).includes(input.verdict)) throw new TypeError('ATTESTATION_FIELDS_INVALID');
  const role = input.role;
  if (![ROLES.VERIFIER, ROLES.ADVERSARY].includes(role)) throw new Error('ATTESTATION_ROLE_INVALID');
  if (input.actorId === packet.actorId) throw new Error('PROPOSER_CANNOT_ATTEST');
  if (role === ROLES.VERIFIER && ![VERDICTS.ACCEPT, VERDICTS.REJECT, VERDICTS.ABSTAIN].includes(input.verdict)) throw new Error('VERIFIER_VERDICT_INVALID');
  if (role === ROLES.ADVERSARY && ![VERDICTS.CLEAR, VERDICTS.CHALLENGE].includes(input.verdict)) throw new Error('ADVERSARY_VERDICT_INVALID');
  if (input.verdict === VERDICTS.CHALLENGE && !nonblank(input.challengeRef)) throw new Error('CHALLENGE_EVIDENCE_REQUIRED');
  const secret = keyFor(keys, input.actorId, role);
  const body = {
    protocol: PROTOCOL, packetHash: packet.packetHash, taskId: packet.taskId,
    actorId: input.actorId, role, verdict: input.verdict,
    evidenceRefs: [...new Set(input.evidenceRefs)],
    challengeRef: input.verdict === VERDICTS.CHALLENGE ? input.challengeRef : null
  };
  return Object.freeze({ ...body, attestationHash: hash(body), signature: mac(body, secret) });
}
function verifyAttestation(packet, attestation, keys, role) {
  if (!isObj(attestation) || attestation.protocol !== PROTOCOL || attestation.packetHash !== packet.packetHash ||
      attestation.taskId !== packet.taskId || attestation.role !== role || !Array.isArray(attestation.evidenceRefs) ||
      !attestation.evidenceRefs.length || attestation.evidenceRefs.some(x => !nonblank(x))) return false;
  if (role === ROLES.VERIFIER && ![VERDICTS.ACCEPT, VERDICTS.REJECT, VERDICTS.ABSTAIN].includes(attestation.verdict)) return false;
  if (role === ROLES.ADVERSARY && (![VERDICTS.CLEAR, VERDICTS.CHALLENGE].includes(attestation.verdict) || (attestation.verdict === VERDICTS.CHALLENGE && !nonblank(attestation.challengeRef)))) return false;
  const { attestationHash, signature, ...body } = attestation;
  if (attestationHash !== hash(body)) return false;
  try { return verifyMac(body, signature, keyFor(keys, attestation.actorId, role)); } catch { return false; }
}
function verifyLedger(records, keys) {
  if (!Array.isArray(records)) return { valid: false, index: -1, reason: 'NOT_AN_ARRAY' };
  let previousHash = ZERO;
  for (let i = 0; i < records.length; i++) {
    const { recordHash, ...body } = records[i] || {};
    if (body.sequence !== i + 1 || body.previousHash !== previousHash || recordHash !== hash(body))
      return { valid: false, index: i, reason: 'CHAIN_OR_RECORD_HASH_MISMATCH' };
    if (keys) {
      const { coordinatorSignature, ...unsigned } = body;
      try { if (!verifyMac(unsigned, coordinatorSignature, keyFor(keys, body.coordinatorId, ROLES.COORDINATOR))) return { valid: false, index: i, reason: 'COORDINATOR_SIGNATURE_INVALID' }; }
      catch { return { valid: false, index: i, reason: 'COORDINATOR_KEY_INVALID' }; }
    }
    previousHash = recordHash;
  }
  return { valid: true, count: records.length, headHash: previousHash };
}
function createCoordinator({ keys, coordinatorId }) {
  const coordinatorSecret = keyFor(keys, coordinatorId, ROLES.COORDINATOR);
  const records = [], committed = new Map(), taskHeads = new Map();
  return Object.freeze({
    coordinatorId,
    inspect: () => records.map(r => structuredClone(r)),
    commit({ packet, verifier, adversary }) {
      if (!verifyPacket(packet, keys)) throw new Error('PACKET_AUTHENTICATION_FAILED');
      if (!verifyAttestation(packet, verifier, keys, ROLES.VERIFIER)) throw new Error('VERIFIER_ATTESTATION_INVALID');
      if (!verifyAttestation(packet, adversary, keys, ROLES.ADVERSARY)) throw new Error('ADVERSARY_ATTESTATION_INVALID');
      if (verifier.actorId === adversary.actorId || verifier.actorId === packet.actorId || adversary.actorId === packet.actorId)
        throw new Error('ACTOR_INDEPENDENCE_FAILED');
      if (verifier.verdict !== VERDICTS.ACCEPT) throw new Error('VERIFIER_DID_NOT_ACCEPT');
      if (adversary.verdict !== VERDICTS.CLEAR) throw new Error('ADVERSARY_CHALLENGE_BLOCKS_COMMIT');
      const refs = [...packet.evidenceRefs, ...verifier.evidenceRefs, ...adversary.evidenceRefs];
      if (refs.some(x => !nonblank(x))) throw new Error('EVIDENCE_INCOMPLETE');
      const key = packet.taskId + ':' + packet.packetHash;
      if (committed.has(key)) return structuredClone(committed.get(key));
      const taskHead = taskHeads.get(packet.taskId);
      if (!taskHead && (packet.sequence !== 1 || packet.previousPacketHash !== ZERO || packet.payload.stateVersion !== 1 || packet.payload.fromState !== 'UNINITIALIZED')) throw new Error('INITIAL_TRANSITION_INVALID');
      if (taskHead && (packet.sequence !== taskHead.sequence + 1 || packet.previousPacketHash !== taskHead.packetHash || packet.payload.stateVersion !== taskHead.stateVersion + 1 || packet.payload.fromState !== taskHead.toState || packet.logicalTime <= taskHead.logicalTime)) throw new Error('STALE_OR_ILLEGAL_TRANSITION');
      const previousHash = records.length ? records[records.length - 1].recordHash : ZERO;
      const body = {
        sequence: records.length + 1, previousHash, event: STATES.COMMITTED,
        coordinatorId: this.coordinatorId, taskId: packet.taskId, packetHash: packet.packetHash,
        logicalTime: packet.logicalTime, packetSequence: packet.sequence, previousPacketHash: packet.previousPacketHash, transition: packet.payload, verifierHash: verifier.attestationHash,
        adversaryHash: adversary.attestationHash, evidenceRefs: [...new Set(refs)].sort()
      };
      const signedBody = { ...body, coordinatorSignature: mac(body, coordinatorSecret) };
      const record = Object.freeze({ ...signedBody, recordHash: hash(signedBody) });
      // Synchronous single-process append: validation completes before this one mutation.
      records.push(record);
      taskHeads.set(packet.taskId, { sequence: packet.sequence, packetHash: packet.packetHash, stateVersion: packet.payload.stateVersion, toState: packet.payload.toState, logicalTime: packet.logicalTime });
      committed.set(key, record);
      return structuredClone(record);
    },
    verify: () => verifyLedger(records, keys)
  });
}
module.exports = { PROTOCOL, ROLES, VERDICTS, STATES, ZERO, canonical, hash, createLogicalClock, createPacket, verifyPacket, createAttestation, verifyAttestation, createCoordinator, verifyLedger };
