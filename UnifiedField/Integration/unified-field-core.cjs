'use strict';

const crypto = require('node:crypto');

const STATE_SCHEMA = 'heavenzfire.unified-field.state.v1';
const EVENT_SCHEMA = 'heavenzfire.event.v1';
const DECISIONS = Object.freeze({ DENY: 0, ABSTAIN: 1, ALLOW: 2 });

function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    assert(Number.isFinite(value), 'CANONICAL_NUMBER_INVALID');
    return JSON.stringify(value);
  }
  assert(typeof value === 'object', 'CANONICAL_TYPE_INVALID');
  assert(!seen.has(value), 'CANONICAL_CYCLE');
  seen.add(value);
  let result;
  if (Array.isArray(value)) {
    result = '[' + value.map(v => canonical(v, seen)).join(',') + ']';
  } else {
    const proto = Object.getPrototypeOf(value);
    assert(proto === Object.prototype || proto === null, 'CANONICAL_OBJECT_INVALID');
    const keys = Object.keys(value).sort();
    result = '{' + keys.map(k => {
      assert(value[k] !== undefined, 'CANONICAL_UNDEFINED');
      return JSON.stringify(k) + ':' + canonical(value[k], seen);
    }).join(',') + '}';
  }
  seen.delete(value);
  return result;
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

function stateDigest(state) {
  const copy = structuredClone(state);
  if (copy.integrity) copy.integrity.stateDigest = '0'.repeat(64);
  return digest(copy);
}

function validateState(state) {
  assert(state && state.schema === STATE_SCHEMA, 'STATE_SCHEMA_UNSUPPORTED');
  assert(typeof state.fieldId === 'string' && state.fieldId.length > 0, 'STATE_FIELD_ID_INVALID');
  assert(Number.isSafeInteger(state.revision) && state.revision >= 0, 'STATE_REVISION_INVALID');
  assert(Array.isArray(state.nodes) && Array.isArray(state.edges), 'STATE_GRAPH_INVALID');
  assert(state.integrity && typeof state.integrity === 'object', 'STATE_INTEGRITY_REQUIRED');
  const ids = new Set();
  for (const node of state.nodes) {
    assert(node && typeof node.nodeId === 'string' && node.nodeId.length > 0, 'NODE_ID_INVALID');
    assert(!ids.has(node.nodeId), 'NODE_ID_DUPLICATE');
    ids.add(node.nodeId);
    assert(/^[a-f0-9]{64}$/.test(node.stateDigest), 'NODE_STATE_DIGEST_INVALID');
    assert(['ACTIVE', 'DEGRADED', 'BLOCKED', 'OFFLINE', 'REVIEW_REQUIRED'].includes(node.status), 'NODE_STATUS_INVALID');
  }
  for (const node of state.nodes) {
    if (node.parentNodeId != null) assert(ids.has(node.parentNodeId), 'PARENT_NODE_NOT_FOUND');
  }
  for (const edge of state.edges) {
    assert(edge && ids.has(edge.from) && ids.has(edge.to), 'EDGE_ENDPOINT_NOT_FOUND');
  }
  assert(state.policy && state.policy.clinicalUseAllowed === false && state.policy.physicalActuationAllowed === false, 'SAFETY_POLICY_INVALID');
  assert(state.policy.defaultDecision === 'ABSTAIN', 'POLICY_DEFAULT_NOT_FAIL_CLOSED');
  return true;
}

function createFieldReducer(initialState) {
  validateState(initialState);
  let state = structuredClone(initialState);
  state.integrity.stateDigest = stateDigest(state);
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
      state.integrity.stateDigest = stateDigest(state);
      seen.set(event.idempotencyKey, eventHash);
      nextSequence += 1;
      return { applied: true, duplicate: false, state: structuredClone(state) };
    }
  });
}

module.exports = { STATE_SCHEMA, EVENT_SCHEMA, canonical, digest, stateDigest, validateState, validateEvent, resolveDecision, calculateMetrics, createFieldReducer };
