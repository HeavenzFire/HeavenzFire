'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRecord, scoreRecord, toLedgerEvent, project } = require('./karma-record.cjs');

const stamp = '2026-12-14T12:00:00.000Z';
function sample(overrides = {}) {
  return {
    action: { category: 'care', description: 'Provided requested assistance.', actorRef: 'local:actor-1', occurredAt: stamp },
    intent: { declared: 'Help was intended.', source: 'self_report', confidence: 0.5 },
    consequences: { outcome: 'benefit', impactMagnitude: 2, confidence: 0.8, affectedPartyRefs: [], evidenceSummary: 'Recipient-confirmed outcome.' },
    balancing: { status: 'not_applicable', repairMagnitude: 0, verified: false },
    evidence: [{ kind: 'first_party_observation', reference: 'local:evidence-1', digest: null, capturedAt: stamp }],
    consent: { subjectConsent: 'self_only', purpose: 'Private reflection', scope: 'private_self', retentionDays: 30, revocable: true },
    framing: { mode: 'none', statement: '', scoringEffect: 'none' },
    ...overrides
  };
}

test('normalizes and emits the shared heavenzfire.event.v1 karma.recorded event', () => {
  const record = normalizeRecord(sample(), { idFactory: () => '11111111-1111-4111-8111-111111111111' });
  const event = toLedgerEvent(record);
  assert.equal(event.schema, 'heavenzfire.event.v1');
  assert.equal(event.eventType, 'karma.recorded');
  assert.equal(event.payload.schema, 'heavenzfire.karma-record.v1');
  assert.equal(event.eventId, '11111111-1111-4111-8111-111111111111');
});

test('scores measurable consequence, never stated intent or metaphysical framing', () => {
  const a = normalizeRecord(sample(), { idFactory: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  const b = normalizeRecord(sample({
    intent: { declared: 'I meant something else.', source: 'self_report', confidence: 1 },
    framing: { mode: 'metaphysical_belief', statement: 'Cosmic balance', scoringEffect: 'none' }
  }), { idFactory: () => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
  assert.deepEqual(scoreRecord(a), scoreRecord(b));
  assert.equal(scoreRecord(a).benefitUnits, 1.6);
  assert.equal(scoreRecord(a).metaphysicalFramingApplied, false);
});

test('splits mixed observed outcomes evenly and gives no credit for unverified repair', () => {
  const record = normalizeRecord(sample({
    consequences: { outcome: 'mixed', impactMagnitude: 4, confidence: 0.5, affectedPartyRefs: [] },
    balancing: { status: 'completed', repairMagnitude: 4, verified: false }
  }));
  const score = scoreRecord(record);
  assert.equal(score.benefitUnits, 1);
  assert.equal(score.harmUnits, 1);
  assert.equal(score.verifiedRepairUnits, 0);
  assert.equal(score.unresolvedHarmUnits, 1);
});

test('credits repair only when completed and verified, capped by observed harm', () => {
  const record = normalizeRecord(sample({
    consequences: { outcome: 'harm', impactMagnitude: 2, confidence: 1, affectedPartyRefs: [] },
    balancing: { status: 'completed', repairMagnitude: 3, verified: true }
  }));
  const score = scoreRecord(record);
  assert.equal(score.verifiedRepairUnits, 2);
  assert.equal(score.unresolvedHarmUnits, 0);
  assert.equal(score.repairCoverage, 1);
});

test('fails closed on denied/withdrawn consent and non-revocable consent', () => {
  assert.throws(() => normalizeRecord(sample({ consent: { subjectConsent: 'denied', purpose: 'x', scope: 'private_self', retentionDays: 1, revocable: true } })), /consent_not_active/);
  assert.throws(() => normalizeRecord(sample({ consent: { subjectConsent: 'self_only', purpose: 'x', scope: 'private_self', retentionDays: 1, revocable: false } })), /consent_must_be_revocable/);
});

test('requires affirmative participant consent for shared scopes', () => {
  assert.throws(() => normalizeRecord(sample({ consent: { subjectConsent: 'self_only', purpose: 'x', scope: 'named_participants', retentionDays: 1, revocable: true } })), /participant_consent_required/);
});

test('rejects malformed score inputs, invalid evidence and invalid repair claims', () => {
  assert.throws(() => normalizeRecord(sample({ consequences: { outcome: 'harm', impactMagnitude: 5, confidence: 1, affectedPartyRefs: [] } })), /integer/);
  assert.throws(() => normalizeRecord(sample({ evidence: [] })), /at least one evidence/);
  assert.throws(() => normalizeRecord(sample({ balancing: { status: 'open', repairMagnitude: 1, verified: true } })), /verified_repair/);
});

test('projects aggregates without identity ranking or metaphysical claims', () => {
  const p = project([sample(), sample({ consequences: { outcome: 'harm', impactMagnitude: 1, confidence: 1, affectedPartyRefs: [] } })], { now: () => stamp });
  assert.equal(p.schema, 'heavenzfire.karma-projection.v1');
  assert.equal(p.recordCount, 2);
  assert.equal(p.totals.benefitUnits, 1.6);
  assert.equal(p.totals.harmUnits, 1);
  assert.ok(p.limitations.includes('not_a_metaphysical_measurement'));
});

test('unknown outcome remains unknown rather than being silently scored as zero', () => {
  const s = scoreRecord(normalizeRecord(sample({ consequences: { outcome: 'unknown', impactMagnitude: 0, confidence: 0, affectedPartyRefs: [] } })));
  assert.equal(s.benefitUnits, 0);
  assert.equal(s.harmUnits, 0);
  assert.equal(s.confidence, 0);
});
