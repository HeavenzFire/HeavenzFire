'use strict';

const crypto = require('node:crypto');

const STATE_SCHEMA = 'heavenzfire.unified-field.state.v1';
const EVENT_SCHEMA = 'heavenzfire.event.v1';
const DECISIONS = Object.freeze({ DENY: 0, ABSTAIN: 1, ALLOW: 2 });

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function digest(value) { return crypto.createHash('sha256').update(canonical(value)).digest('hex'); }
function assert(condition, code) { if (!condition) { const e = new Error(code); e.code = code; throw e; } }

function validateEvent(event) {
  assert(event && typeof event === 'object' && !Array.isArray(event), 'EVENT_INVALID');
  assert(event.schema === EVENT_SCHEMA, 'EVENT_SCHEMA_UNSUPPORTED');
  for (const key of ['eventId', 'aggregateId', 'eventType', 'producerId', 'occurredAt', 'idempotencyKey']) {
    assert(typeof event[key] === 'string' && event[key].length > 0, 'EVENT_FIELD_INVALID:' + key);
  }
  assert(Number.isSafeInteger(event.sequence) && event.sequence > 0, 'EVENT_SEQUENCE_INVALID');
  assert(Number.isSafeInteger(event.expectedRevision) && event.expectedRevision >= 0, 'EVENT_REVISION_INVALID');
  assert(event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload), 'EVENT_PAYLOAD_INVALID');
  return true;
}

// Ternary policy: any DENY dominates; otherwise any ABSTAIN dominates; ALLOW
// is possible only when every required gate explicitly returns ALLOW.
function resolveDecision(decisions) {
  assert(Array.isArray(decisions) && decisions.length > 0, 'DECISIONS_REQUIRED');
  for (const d of decisions) assert(Object.prototype.hasOwnProperty.call(DECISIONS, d), 'DECISION_INVALID');
  if (decisions.includes('DENY')) return 'DENY';
  if (decisions.includes('ABSTAIN')) return 'ABSTAIN';
  return 'ALLOW';
}

function calculateMetrics(nodes, expectedNodeIds) {
  assert(Array.isArray(nodes) && Array.isArray(expectedNodeIds), 'METRIC_INPUT_INVALID');
  const expected = [...new Set(expectedNodeIds)];
  const byId = new Map(nodes.map(n => [n.nodeId, n]));
  const reporting = expected.map(id => byId.get(id)).filter(n => n && ['ACTIVE', 'DEGRADED', 'REVIEW_REQUIRED', 'BLOCKED'].includes(n.status));
  const availability = expected.length ? reporting.length / expected.length : 0;
  const active = reporting.filter(n => n.status === 'ACTIVE');
  const digestCounts = new Map();
  for (const n of active) digestCounts.set(n.stateDigest, (digestCounts.get(n.stateDigest) || 0) + 1);
  const coherence = active.length ? Math.max(0, ...digestCounts.values()) / active.length : 0;

  const phased = active.filter(n => Number.isFinite(n.phaseRadians) && Number.isFinite(n.phaseWeight) && n.phaseWeight > 0);
  let resonance = null;
  if (phased.length) {
    const re = phased.reduce((s, n) => s + n.phaseWeight * Math.cos(n.phaseRadians), 0);
    const im = phased.reduce((s, n) => s + n.phaseWeight * Math.sin(n.phaseRadians), 0);
    const totalWeight = phased.reduce((s, n) => s + n.phaseWeight, 0);
    resonance = Math.sqrt(re * re + im * im) / totalWeight;
    resonance = Math.min(1, Math.max(0, resonance));
  }
  return Object.freeze({
    expectedNodes: expected.length,
    reportingNodes: reporting.length,
    activeNodes: active.length,
    availability,
    coherence,
    resonance,
    definitions: Object.freeze({
      availability: 'reporting expected nodes / expected nodes',
      coherence: 'largest same-stateDigest cohort among ACTIVE reporting nodes / ACTIVE reporting nodes',
      resonance: 'magnitude of weighted circular mean of declared software phaseRadians / sum of phaseWeight; null when no active phase samples'
    })
  });
}

function createFieldReducer(initialState) {
  assert(initialState && initialState.schema === STATE_SCHEMA, 'STATE_SCHEMA_UNSUPPORTED');
  let state = structuredClone(initialState);
  const seen = new Map();
  let nextSequence = 1;

  return Object.freeze({
    snapshot: () => structuredClone(state),
    apply(event) {
      validateEvent(event);
      const prior = seen.get(event.idempotencyKey);
      const eventHash = digest(event);
      if (prior) {
        assert(prior === eventHash, 'IDEMPOTENCY_KEY_CONFLICT');
        return { applied: false, duplicate: true, state: structuredClone(state) };
      }
      assert(event.sequence === nextSequence, 'EVENT_SEQUENCE_GAP');
      assert(event.expectedRevision === state.revision, 'REVISION_CONFLICT');
      assert(event.aggregateId === state.fieldId, 'AGGREGATE_MISMATCH');
      if (event.eventType === 'NODE_STATUS_REPORTED') {
        const node = state.nodes.find(n => n.nodeId === event.payload.nodeId);
        assert(node, 'NODE_NOT_FOUND');
        assert(['ACTIVE', 'DEGRADED', 'BLOCKED', 'OFFLINE', 'REVIEW_REQUIRED'].includes(event.payload.status), 'NODE_STATUS_INVALID');
        node.status = event.payload.status;
        node.observedAt = event.occurredAt;
      } else if (event.eventType === 'NODE_STATE_DIGEST_REPORTED') {
        const node = state.nodes.find(n => n.nodeId === event.payload.nodeId);
        assert(node, 'NODE_NOT_FOUND');
        assert(/^[a-f0-9]{64}$/.test(event.payload.stateDigest), 'STATE_DIGEST_INVALID');
        node.stateDigest = event.payload.stateDigest;
        node.observedAt = event.occurredAt;
      } else {
        assert(false, 'EVENT_TYPE_UNSUPPORTED');
      }
      state.revision += 1;
      seen.set(event.idempotencyKey, eventHash);
      nextSequence += 1;
      return { applied: true, duplicate: false, state: structuredClone(state) };
    }
  });
}

module.exports = { STATE_SCHEMA, EVENT_SCHEMA, canonical, digest, validateEvent, resolveDecision, calculateMetrics, createFieldReducer };
