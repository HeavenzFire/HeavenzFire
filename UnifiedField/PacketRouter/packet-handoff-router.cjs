'use strict';

const { verifySignedPacket } = require('../QuantumLab/signed-packet-auth.cjs');

const EVENT_PROTOCOL = 'heavenzfire.event.v1';
const EVENT_TYPES = Object.freeze([
  'task.proposed', 'task.result', 'agent.heartbeat', 'audit.recorded', 'control.requested'
]);
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST_RE = /^sha256:[a-f0-9]{64}$/;\nconst EVENT_PACKET_TYPES = Object.freeze({\n  'task.proposed': 'TASK_PROPOSAL', 'task.result': 'TASK_RESULT',\n  'agent.heartbeat': 'HEARTBEAT', 'audit.recorded': 'AUDIT_EVENT',\n  'control.requested': 'CONTROL'\n});\nconst EVENT_FIELDS = Object.freeze(['protocol', 'event_id', 'event_type', 'occurred_at', 'source_id', 'destination_id', 'correlation_id', 'causation_id', 'evidence_refs', 'body']);

function reject(reason) { return Object.freeze({ ok: false, status: 'rejected', reason }); }
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function validateEvent(event, knownAgents) {
  if (!isRecord(event) || event.protocol !== EVENT_PROTOCOL) return 'event_protocol_invalid';\n  const keys = Object.keys(event);\n  if (keys.length !== EVENT_FIELDS.length || keys.some(key => !EVENT_FIELDS.includes(key))) return 'event_fields_invalid';
  if (typeof event.event_id !== 'string' || !ID_RE.test(event.event_id)) return 'event_id_invalid';
  if (!EVENT_TYPES.includes(event.event_type)) return 'event_type_invalid';
  if (!Number.isSafeInteger(event.occurred_at) || event.occurred_at < 0) return 'event_time_invalid';
  if (typeof event.source_id !== 'string' || !knownAgents.has(event.source_id)) return 'event_source_unknown';
  if (typeof event.destination_id !== 'string' || !knownAgents.has(event.destination_id)) return 'event_destination_unknown';
  if (event.correlation_id !== null && (typeof event.correlation_id !== 'string' || !ID_RE.test(event.correlation_id))) {
    return 'correlation_id_invalid';
  }
  if (event.causation_id !== null && (typeof event.causation_id !== 'string' || !ID_RE.test(event.causation_id))) {
    return 'causation_id_invalid';
  }
  if (!Array.isArray(event.evidence_refs) || event.evidence_refs.length > 128 ||
      event.evidence_refs.some(ref => typeof ref !== 'string' || !DIGEST_RE.test(ref))) return 'evidence_refs_invalid';
  if (!isRecord(event.body)) return 'event_body_invalid';
  return null;
}

function createHandoffRouter({ keyring, store, knownAgents, routes, now = () => Date.now(), maxClockSkewMs = 300000 } = {}) {
  if (!keyring || !store || typeof store.accept !== 'function' || typeof store.canAccept !== 'function') {
    throw new TypeError('trusted_keyring_and_atomic_chain_store_required');
  }
  if (!Array.isArray(knownAgents) || knownAgents.length === 0 ||
      knownAgents.some(id => typeof id !== 'string' || !ID_RE.test(id)) ||
      new Set(knownAgents).size !== knownAgents.length) throw new TypeError('known_agents_invalid');
  if (!isRecord(routes)) throw new TypeError('route_table_invalid');
  const agents = new Set(knownAgents);
  const routeTable = new Map();
  for (const [eventType, destinations] of Object.entries(routes)) {
    if (!EVENT_TYPES.includes(eventType) || !Array.isArray(destinations) ||
        destinations.some(id => !agents.has(id)) || new Set(destinations).size !== destinations.length) {
      throw new TypeError('route_table_entry_invalid:' + eventType);
    }
    routeTable.set(eventType, new Set(destinations));
  }

  return Object.freeze({
    async route(rawPacket) {
      const checked = await verifySignedPacket({
        packet: rawPacket,
        keyring,
        store,
        now: now(),
        maxClockSkewMs
      });
      if (!checked.ok) return reject('packet_' + checked.reason);

      // The signed-packet verifier has atomically consumed the sender sequence.
      // Routing is a decision only: this module never performs network or task execution.
      const packet = typeof rawPacket === 'string' ? JSON.parse(rawPacket) : rawPacket;
      const event = packet.payload.event;
      const eventError = validateEvent(event, agents);
      if (eventError) return reject(eventError);
      if (event.source_id !== packet.sender_id) return reject('event_source_sender_mismatch');\n      if (EVENT_PACKET_TYPES[event.event_type] !== packet.packet_type) return reject('event_packet_type_mismatch');

      const allowed = routeTable.get(event.event_type);
      if (!allowed || !allowed.has(event.destination_id)) return reject('route_not_allowlisted');

      return Object.freeze({
        ok: true,
        status: 'route_decided',
        protocol: 'heavenzfire.packet.v1',
        packet_id: checked.packetId,
        packet_hash: checked.packetHash,
        event_id: event.event_id,
        event_type: event.event_type,
        source_id: event.source_id,
        destination_id: event.destination_id,
        correlation_id: event.correlation_id,
        evidence_refs: Object.freeze([...event.evidence_refs]),
        dispatch_authorized: false
      });
    }
  });
}

module.exports = { EVENT_PROTOCOL, EVENT_TYPES, createHandoffRouter, validateEvent };
