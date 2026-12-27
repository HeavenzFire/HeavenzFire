'use strict';

const crypto = require('node:crypto');

const RECORD_SCHEMA = 'heavenzfire.karma-record.v1';
const EVENT_SCHEMA = 'heavenzfire.event.v1';
const MAX_TEXT = 500;
const OUTCOMES = new Set(['benefit', 'harm', 'mixed', 'none_observed', 'unknown']);
const CATEGORIES = new Set(['care', 'harm', 'repair', 'stewardship', 'deception', 'boundary', 'other']);

function text(value, field, max = MAX_TEXT, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) throw new TypeError(field + ' must be a ' + (allowEmpty ? 'string' : 'non-empty string'));
  if (value.length > max) throw new RangeError(field + ' exceeds ' + max + ' characters');
  return value.trim();
}
function iso(value, field) {
  const v = text(value, field, 64);
  if (Number.isNaN(Date.parse(v)) || !/^\d{4}-\d\d-\d\dT/.test(v)) throw new TypeError(field + ' must be an ISO-8601 timestamp');
  return new Date(v).toISOString();
}
function integer(value, field, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(field + ' must be an integer from ' + min + ' to ' + max);
  return value;
}
function unit(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new RangeError(field + ' must be between 0 and 1');
  return value;
}
function array(value, field, max) {
  if (!Array.isArray(value) || value.length > max) throw new TypeError(field + ' must be an array with at most ' + max + ' items');
  return value;
}

function normalizeRecord(input, options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('record must be an object');
  const now = options.now || (() => new Date().toISOString());
  const action = input.action || {};
  const intent = input.intent || {};
  const consequences = input.consequences || {};
  const balancing = input.balancing || {};
  const consent = input.consent || {};
  const framing = input.framing || {};
  if (!CATEGORIES.has(action.category)) throw new TypeError('action.category is invalid');
  if (!OUTCOMES.has(consequences.outcome)) throw new TypeError('consequences.outcome is invalid');
  if (!['self_report', 'direct_quote_with_consent', 'unknown'].includes(intent.source)) throw new TypeError('intent.source is invalid');
  if (!['not_applicable', 'open', 'offered', 'in_progress', 'completed', 'disputed'].includes(balancing.status)) throw new TypeError('balancing.status is invalid');
  if (!['granted', 'self_only', 'not_required_for_nonpersonal', 'denied', 'withdrawn'].includes(consent.subjectConsent)) throw new TypeError('consent.subjectConsent is invalid');
  if (!['private_self', 'named_participants', 'aggregate_local'].includes(consent.scope)) throw new TypeError('consent.scope is invalid');
  if (!['metaphysical_belief', 'cultural_or_spiritual_reflection', 'secular_reflection', 'none'].includes(framing.mode)) throw new TypeError('framing.mode is invalid');
  if (consent.subjectConsent === 'denied' || consent.subjectConsent === 'withdrawn') throw new Error('consent_not_active');
  if (consent.scope !== 'private_self' && consent.subjectConsent !== 'granted' && consent.subjectConsent !== 'not_required_for_nonpersonal') throw new Error('participant_consent_required');
  if (consent.revocable !== true) throw new Error('consent_must_be_revocable');
  const evidence = array(input.evidence, 'evidence', 20);
  if (!evidence.length) throw new TypeError('at least one evidence reference is required');
  const normalizedEvidence = evidence.map((e, i) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new TypeError('evidence[' + i + '] must be an object');
    if (!['first_party_observation', 'consented_statement', 'artifact', 'independent_confirmation', 'self_report'].includes(e.kind)) throw new TypeError('evidence[' + i + '].kind is invalid');
    const digest = e.digest == null ? null : text(e.digest, 'evidence.digest', 64);
    if (digest !== null && !/^[a-f0-9]{64}$/.test(digest)) throw new TypeError('evidence.digest must be lowercase SHA-256');
    return { kind: e.kind, reference: text(e.reference, 'evidence.reference', 300), digest, capturedAt: iso(e.capturedAt, 'evidence.capturedAt') };
  });
  const recordId = input.recordId || (options.idFactory || crypto.randomUUID)();
  if (typeof recordId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordId)) throw new TypeError('recordId must be a UUID');
  const record = {
    schema: RECORD_SCHEMA,
    recordId,
    recordedAt: iso(input.recordedAt || now(), 'recordedAt'),
    action: {
      category: action.category,
      description: text(action.description, 'action.description'),
      actorRef: text(action.actorRef, 'action.actorRef', 128),
      occurredAt: iso(action.occurredAt, 'action.occurredAt'),
      contextRef: action.contextRef == null ? null : text(action.contextRef, 'action.contextRef', 128)
    },
    intent: {
      declared: text(intent.declared || '', 'intent.declared', MAX_TEXT, true),
      source: intent.source,
      confidence: intent.confidence == null ? 0 : unit(intent.confidence, 'intent.confidence')
    },
    consequences: {
      outcome: consequences.outcome,
      impactMagnitude: integer(consequences.impactMagnitude, 'consequences.impactMagnitude', 0, 4),
      confidence: unit(consequences.confidence, 'consequences.confidence'),
      affectedPartyRefs: array(consequences.affectedPartyRefs || [], 'affectedPartyRefs', 20).map(x => text(x, 'affectedPartyRef', 128)),
      evidenceSummary: text(consequences.evidenceSummary || '', 'evidenceSummary', MAX_TEXT, true)
    },
    balancing: {
      status: balancing.status,
      repairMagnitude: integer(balancing.repairMagnitude, 'balancing.repairMagnitude', 0, 4),
      verified: balancing.verified === true,
      note: text(balancing.note || '', 'balancing.note', MAX_TEXT, true),
      relatedRecordIds: array(balancing.relatedRecordIds || [], 'relatedRecordIds', 50).map(x => text(x, 'relatedRecordId', 64))
    },
    evidence: normalizedEvidence,
    consent: {
      subjectConsent: consent.subjectConsent,
      purpose: text(consent.purpose, 'consent.purpose', 200),
      scope: consent.scope,
      retentionDays: integer(consent.retentionDays, 'consent.retentionDays', 0, 3650),
      revocable: true,
      consentReceiptRef: consent.consentReceiptRef == null ? null : text(consent.consentReceiptRef, 'consentReceiptRef', 128)
    },
    framing: {
      mode: framing.mode,
      statement: text(framing.statement || '', 'framing.statement', MAX_TEXT, true),
      scoringEffect: 'none'
    }
  };
  if (record.balancing.verified && record.balancing.status !== 'completed') throw new Error('verified_repair_requires_completed_status');
  if (record.balancing.status === 'completed' && record.balancing.repairMagnitude > 0 && !record.balancing.verified) {
    // A claimed repair remains unverified and receives no balancing credit.
  }
  return record;
}

/*
 * Observable score, not a moral or metaphysical judgement.
 * impactUnits = impactMagnitude * consequenceConfidence.
 * Benefit and harm are reported separately; mixed is split 50/50.
 * Verified repair units = repairMagnitude * consequenceConfidence only when completed+verified.
 * No cross-person ranking, lifetime debt, inferred intent bonus, or punishment multiplier.
 */
function scoreRecord(record) {
  const c = record.consequences;
  const gross = c.impactMagnitude * c.confidence;
  let benefitUnits = 0;
  let harmUnits = 0;
  if (c.outcome === 'benefit') benefitUnits = gross;
  if (c.outcome === 'harm') harmUnits = gross;
  if (c.outcome === 'mixed') { benefitUnits = gross / 2; harmUnits = gross / 2; }
  const claimedRepairUnits = record.balancing.status === 'completed' && record.balancing.verified
    ? record.balancing.repairMagnitude * c.confidence : 0;
  const verifiedRepairUnits = Math.min(harmUnits, claimedRepairUnits);
  const unresolvedHarmUnits = Math.max(0, harmUnits - verifiedRepairUnits);
  const repairCoverage = harmUnits === 0 ? null : Math.min(1, verifiedRepairUnits / harmUnits);
  return {
    model: 'observable-impact.v1',
    benefitUnits: round(benefitUnits),
    harmUnits: round(harmUnits),
    verifiedRepairUnits: round(verifiedRepairUnits),
    unresolvedHarmUnits: round(unresolvedHarmUnits),
    repairCoverage: repairCoverage === null ? null : round(repairCoverage),
    confidence: c.confidence,
    metaphysicalFramingApplied: false
  };
}
function round(n) { return Math.round(n * 10000) / 10000; }

function toLedgerEvent(record, options = {}) {
  const normalized = normalizeRecord(record, options);
  return {
    schema: EVENT_SCHEMA,
    eventId: normalized.recordId,
    eventType: 'karma.recorded',
    occurredAt: normalized.action.occurredAt,
    recordedAt: normalized.recordedAt,
    source: { component: 'heavenzfire.karma', version: '1.0.0' },
    subjectRef: normalized.action.actorRef,
    payload: normalized,
    projections: { score: scoreRecord(normalized) }
  };
}

function project(records, options = {}) {
  const normalized = records.map(r => normalizeRecord(r, options));
  const score = normalized.reduce((a, r) => {
    const s = scoreRecord(r);
    a.benefitUnits += s.benefitUnits;
    a.harmUnits += s.harmUnits;
    a.verifiedRepairUnits += s.verifiedRepairUnits;
    a.unresolvedHarmUnits += s.unresolvedHarmUnits;
    return a;
  }, { benefitUnits: 0, harmUnits: 0, verifiedRepairUnits: 0, unresolvedHarmUnits: 0 });
  const count = normalized.length;
  return {
    schema: 'heavenzfire.karma-projection.v1',
    generatedAt: (options.now || (() => new Date().toISOString()))(),
    scope: 'local-consented',
    recordCount: count,
    totals: Object.fromEntries(Object.entries(score).map(([k, v]) => [k, round(v)])),
    repairCoverage: score.harmUnits === 0 ? null : round(Math.min(1, score.verifiedRepairUnits / score.harmUnits)),
    limitations: ['not_a_moral_verdict', 'not_a_metaphysical_measurement', 'no_person_ranking', 'unknown_is_not_zero_harm']
  };
}

module.exports = { RECORD_SCHEMA, EVENT_SCHEMA, normalizeRecord, scoreRecord, toLedgerEvent, project };
