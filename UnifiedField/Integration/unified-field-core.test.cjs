'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { STATE_SCHEMA, EVENT_SCHEMA, digest, resolveDecision, calculateMetrics, createFieldReducer } = require('./unified-field-core.cjs');

const z = '0'.repeat(64), a = 'a'.repeat(64), b = 'b'.repeat(64);
function state() {
  return {
    schema: STATE_SCHEMA, fieldId: 'field-test', epoch: 1, revision: 0,
    generatedAt: '2026-12-14T12:00:00.000Z',
    authority: { coordinatorId: 'test-coordinator', policyVersion: 'policy-v1', approvalRef: null },
    nodes: [
      { nodeId: 'sophia:macro', subsystem: 'sophia', scope: 'macro', status: 'ACTIVE', capabilities: ['observe'], stateDigest: a, observedAt: '2026-12-14T12:00:00.000Z', phaseRadians: 0, phaseWeight: 1 },
      { nodeId: 'gatekeeper:cell', subsystem: 'gatekeeper', scope: 'cell', status: 'ACTIVE', capabilities: ['policy.evaluate'], stateDigest: a, observedAt: '2026-12-14T12:00:00.000Z', phaseRadians: 0, phaseWeight: 1 },
      { nodeId: 'pbpk:micro', subsystem: 'pbpk', scope: 'micro', status: 'DEGRADED', capabilities: ['model.simulate'], stateDigest: b, observedAt: '2026-12-14T12:00:00.000Z', phaseRadians: null, phaseWeight: 1 }
    ],
    edges: [], policy: { decisionOrder: ['DENY', 'ABSTAIN', 'ALLOW'], defaultDecision: 'ABSTAIN', clinicalUseAllowed: false, physicalActuationAllowed: false, networkEgress: 'DENY' },
    integrity: { eventSchema: EVENT_SCHEMA, ledgerHead: z, stateDigest: z }
  };
}
function event(sequence, expectedRevision, payload, eventType='NODE_STATUS_REPORTED', id='event-'+sequence) {
  return { schema: EVENT_SCHEMA, eventId: id, aggregateId: 'field-test', eventType, producerId: 'test', occurredAt: '2026-12-14T12:01:00.000Z', sequence, expectedRevision, idempotencyKey: 'idem-'+id, payload };
}

test('decision lattice is fail-closed: DENY > ABSTAIN > ALLOW', () => {
  assert.equal(resolveDecision(['ALLOW', 'ALLOW']), 'ALLOW');
  assert.equal(resolveDecision(['ALLOW', 'ABSTAIN']), 'ABSTAIN');
  assert.equal(resolveDecision(['ALLOW', 'DENY', 'ABSTAIN']), 'DENY');
});
test('metrics use explicit denominators and circular phase definition', () => {
  const m = calculateMetrics(state().nodes, ['sophia:macro', 'gatekeeper:cell', 'pbpk:micro', 'oasis:macro']);
  assert.equal(m.availability, 0.75);
  assert.equal(m.coherence, 1);
  assert.ok(Math.abs(m.resonance - 1) < 1e-12);
  assert.equal(calculateMetrics([], []).resonance, null);
});
test('initial graph rejects duplicate node identities and unsafe policy flags', () => {
  const duplicate = state();
  duplicate.nodes.push({ ...duplicate.nodes[0] });
  assert.throws(() => createFieldReducer(duplicate), { code: 'NODE_ID_DUPLICATE' });
  const unsafe = state();
  unsafe.policy.physicalActuationAllowed = true;
  assert.throws(() => createFieldReducer(unsafe), { code: 'SAFETY_POLICY_INVALID' });
});
test('state reducer applies one causally ordered event and increments revision', () => {
  const r = createFieldReducer(state());
  const result = r.apply(event(1, 0, { nodeId: 'pbpk:micro', status: 'ACTIVE' }));
  assert.equal(result.applied, true);
  assert.equal(result.state.revision, 1);
  assert.equal(result.state.nodes[2].status, 'ACTIVE');
});
test('duplicate idempotency key with identical bytes is a no-op', () => {
  const r = createFieldReducer(state()), e = event(1, 0, { nodeId: 'pbpk:micro', status: 'ACTIVE' });
  r.apply(e);
  const duplicate = r.apply(e);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.state.revision, 1);
});
test('idempotency key reuse with changed payload is rejected', () => {
  const r = createFieldReducer(state()), e = event(1, 0, { nodeId: 'pbpk:micro', status: 'ACTIVE' });
  r.apply(e);
  assert.throws(() => r.apply({ ...e, payload: { nodeId: 'pbpk:micro', status: 'BLOCKED' } }), { code: 'IDEMPOTENCY_KEY_CONFLICT' });
});
test('stale revision is rejected without mutating state', () => {
  const r = createFieldReducer(state());
  assert.throws(() => r.apply(event(1, 9, { nodeId: 'pbpk:micro', status: 'ACTIVE' })), { code: 'REVISION_CONFLICT' });
  assert.equal(r.snapshot().revision, 0);
});
test('sequence gap is rejected', () => {
  const r = createFieldReducer(state());
  assert.throws(() => r.apply(event(2, 0, { nodeId: 'pbpk:micro', status: 'ACTIVE' })), { code: 'EVENT_SEQUENCE_GAP' });
});
test('unknown event type is rejected', () => {
  const r = createFieldReducer(state());
  assert.throws(() => r.apply(event(1, 0, {}, 'EXECUTE_SHELL')), { code: 'EVENT_TYPE_UNSUPPORTED' });
});
test('canonical digest is independent of object insertion order', () => {
  assert.equal(digest({ b: 2, a: 1 }), digest({ a: 1, b: 2 }));
});
test('canonical hashing rejects cycles and non-finite values', () => {
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => digest(cycle), { code: 'CANONICAL_CYCLE' });
  assert.throws(() => digest({ value: Number.NaN }), { code: 'CANONICAL_NUMBER_INVALID' });
});
test('materialized state digest changes after a committed state transition', () => {
  const r = createFieldReducer(state()), before = r.snapshot().integrity.stateDigest;
  const after = r.apply(event(1, 0, { nodeId: 'pbpk:micro', status: 'ACTIVE' })).state.integrity.stateDigest;
  assert.notEqual(after, before);
  assert.match(after, /^[a-f0-9]{64}$/);
});
test('missing node and malformed state digest fail closed', () => {
  const r = createFieldReducer(state());
  assert.throws(() => r.apply(event(1, 0, { nodeId: 'missing', status: 'ACTIVE' })), { code: 'NODE_NOT_FOUND' });
  assert.throws(() => r.apply(event(1, 0, { nodeId: 'sophia:macro', stateDigest: 'not-a-hash' }, 'NODE_STATE_DIGEST_REPORTED')), { code: 'STATE_DIGEST_INVALID' });
});
