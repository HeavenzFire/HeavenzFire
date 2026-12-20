'use strict';

const CONSENT = Object.freeze(['REQUESTED', 'DECLINED', 'UNKNOWN']);
const OUTCOMES = Object.freeze([
  'NO_ANSWER',
  'LEFT_OFFICE_APPROVED_VOICEMAIL',
  'RECONNECTED_NOT_QUALIFIED',
  'RECONNECTED_QUALIFIED',
  'CALLBACK_DECLINED',
  'INVALID_CONTACT'
]);
const FORBIDDEN_KEYS = new Set([
  'phone', 'phonenumber', 'callernumber', 'fromnumber', 'tonumber',
  'email', 'emailaddress', 'address', 'streetaddress', 'rawaudio',
  'recording', 'transcript', 'freetext', 'messagebody', 'ssn',
  'taxid', 'bankaccount', 'paymentcard', 'diagnosis', 'medicalrecord',
  'casefacts', 'legalnarrative'
]);

function assertIso(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(field + ' must be an ISO-compatible timestamp string');
  }
}
function requiredString(value, field, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new TypeError(field + ' must be a non-empty string of at most ' + max + ' characters');
  }
  return value.trim();
}
function rejectSensitiveFields(value, path = 'input') {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = key.replace(/[^a-z]/gi, '').toLowerCase();
    if (FORBIDDEN_KEYS.has(normalizedKey)) throw new TypeError(path + '.' + key + ' is prohibited; use an approved opaque contact token');
    rejectSensitiveFields(child, path + '.' + key);
  }
}
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1);
  return sorted[index];
}

function createLedger(options = {}) {
  const now = options.now || (() => new Date().toISOString());
  const leads = new Map();
  const providerEventIds = new Map();
  let boundTenantId = options.tenantId ? requiredString(options.tenantId, 'tenantId', 100) : null;
  const attemptIds = new Map();
  const conversionIds = new Map();

  function ingestMissedCall(input) {
    rejectSensitiveFields(input);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('event must be an object');
    const tenantId = requiredString(input.tenantId, 'tenantId', 100);
    if (boundTenantId === null) boundTenantId = tenantId;
    if (tenantId !== boundTenantId) throw new Error('tenant_scope_mismatch');
    const eventId = requiredString(input.eventId, 'eventId', 180);
    const providerEventId = requiredString(input.providerEventId, 'providerEventId', 180);
    const channel = requiredString(input.channel, 'channel', 40);
    if (channel !== 'INBOUND_VOICE') throw new TypeError('channel must be INBOUND_VOICE');
    assertIso(input.receivedAt, 'receivedAt');
    if (!CONSENT.includes(input.callbackConsent)) throw new TypeError('callbackConsent must be REQUESTED, DECLINED, or UNKNOWN');

    const providerKey = tenantId + ':' + providerEventId;
    if (providerEventIds.has(providerKey)) {
      return { accepted: false, duplicate: true, event: structuredClone(leads.get(providerEventIds.get(providerKey))) };
    }
    if (leads.has(eventId)) throw new Error('eventId_conflict');
    let state;
    if (input.callbackConsent === 'REQUESTED') {
      requiredString(input.contactToken, 'contactToken', 256);
      if (/^\+?\d[\d\s().-]{6,}$/.test(input.contactToken)) throw new TypeError('contactToken must be opaque, not a phone number');
      requiredString(input.consentDisclosureVersion, 'consentDisclosureVersion', 80);
      assertIso(input.consentCapturedAt, 'consentCapturedAt');
      if (Date.parse(input.consentCapturedAt) < Date.parse(input.receivedAt) - 300000) {
        throw new TypeError('consentCapturedAt cannot precede receivedAt by more than five minutes');
      }
      state = 'CALLBACK_QUEUED';
    } else {
      if (input.contactToken !== undefined && input.contactToken !== null) {
        throw new TypeError('contactToken must not be retained unless callback permission is REQUESTED');
      }
      state = input.callbackConsent === 'DECLINED' ? 'SUPPRESSED' : 'REVIEW_REQUIRED';
    }

    const event = {
      eventId, tenantId, providerEventId, channel, receivedAt: input.receivedAt,
      callbackConsent: input.callbackConsent,
      state,
      contactToken: input.callbackConsent === 'REQUESTED' ? input.contactToken : null,
      consentDisclosureVersion: input.callbackConsent === 'REQUESTED' ? input.consentDisclosureVersion : null,
      consentCapturedAt: input.callbackConsent === 'REQUESTED' ? input.consentCapturedAt : null,
      callbackAttempts: [],
      recoveredAt: null,
      recoveryEvidenceRef: null,
      conversion: null
    };
    leads.set(eventId, event);
    providerEventIds.set(providerKey, eventId);
    return { accepted: true, duplicate: false, event: structuredClone(event) };
  }

  function recordHumanCallback(input) {
    rejectSensitiveFields(input);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('callback must be an object');
    const eventId = requiredString(input.eventId, 'eventId', 180);
    const attemptId = requiredString(input.attemptId, 'attemptId', 180);
    const actorId = requiredString(input.actorId, 'actorId', 120);
    const outcome = requiredString(input.outcome, 'outcome', 60);
    const event = leads.get(eventId);
    if (!event) throw new Error('lead_event_not_found');
    if (event.state === 'SUPPRESSED' || event.state === 'REVIEW_REQUIRED') throw new Error('callback_not_authorized_for_event_state');
    if (event.state === 'CALLBACK_DECLINED') throw new Error('callback_suppressed_after_withdrawal');
    if (event.state === 'INVALID_CONTACT') throw new Error('callback_suppressed_invalid_contact');
    if (attemptIds.has(attemptId)) {
      if (attemptIds.get(attemptId) !== eventId) throw new Error('attemptId_conflict');
      return { accepted: false, duplicate: true, event: structuredClone(event) };
    }
    if (event.recoveredAt) throw new Error('lead_already_recovered');
    if (!OUTCOMES.includes(outcome)) throw new TypeError('unsupported callback outcome');
    const connected = outcome === 'RECONNECTED_NOT_QUALIFIED' || outcome === 'RECONNECTED_QUALIFIED' || outcome === 'CALLBACK_DECLINED';
    assertIso(input.attemptedAt, 'attemptedAt');
    if (Date.parse(input.attemptedAt) < Date.parse(event.receivedAt)) throw new TypeError('attemptedAt cannot precede receivedAt');
    if (connected) {
      assertIso(input.contactedAt, 'contactedAt');
      if (Date.parse(input.contactedAt) < Date.parse(input.attemptedAt)) throw new TypeError('contactedAt cannot precede attemptedAt');
    } else if (input.contactedAt !== undefined) {
      throw new TypeError('contactedAt is valid only for a two-way human connection');
    }
    if (outcome === 'RECONNECTED_QUALIFIED') {
      requiredString(input.evidenceRef, 'evidenceRef', 240);
      if (input.humanConfirmedQualifiedIntent !== true) throw new TypeError('qualified recovery requires humanConfirmedQualifiedIntent=true');
    }
    const attempt = {
      attemptId, actorId, attemptedAt: input.attemptedAt, outcome,
      contactedAt: connected ? input.contactedAt : null,
      evidenceRef: outcome === 'RECONNECTED_QUALIFIED' ? input.evidenceRef : null,
      humanConfirmedQualifiedIntent: outcome === 'RECONNECTED_QUALIFIED'
    };
    event.callbackAttempts.push(attempt);
    attemptIds.set(attemptId, eventId);
    if (outcome === 'CALLBACK_DECLINED') event.state = 'CALLBACK_DECLINED';
    else if (outcome === 'INVALID_CONTACT') event.state = 'INVALID_CONTACT';
    else if (outcome === 'RECONNECTED_QUALIFIED' && !event.recoveredAt) {
      event.recoveredAt = input.contactedAt;
      event.recoveryEvidenceRef = input.evidenceRef;
      event.state = 'RECOVERED';
    } else if (connected && event.state !== 'RECOVERED') event.state = 'CONNECTED_NOT_QUALIFIED';
    return { accepted: true, duplicate: false, event: structuredClone(event) };
  }

  function recordConversion(input) {
    rejectSensitiveFields(input);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('conversion must be an object');
    const eventId = requiredString(input.eventId, 'eventId', 180);
    const conversionId = requiredString(input.conversionId, 'conversionId', 180);
    const actorId = requiredString(input.actorId, 'actorId', 120);
    const event = leads.get(eventId);
    if (!event) throw new Error('lead_event_not_found');
    if (!event.recoveredAt) throw new Error('conversion_requires_recovered_lead');
    if (conversionIds.has(conversionId)) {
      if (conversionIds.get(conversionId) !== eventId) throw new Error('conversionId_conflict');
      return { accepted: false, duplicate: true, event: structuredClone(event) };
    }
    if (event.conversion) throw new Error('conversion_already_recorded');
    assertIso(input.convertedAt, 'convertedAt');
    requiredString(input.evidenceRef, 'evidenceRef', 240);
    event.conversion = { conversionId, actorId, convertedAt: input.convertedAt, evidenceRef: input.evidenceRef };
    conversionIds.set(conversionId, eventId);
    return { accepted: true, duplicate: false, event: structuredClone(event) };
  }

  function snapshotMetrics(at = now()) {
    assertIso(at, 'metricsAt');
    const all = [...leads.values()];
    const eligible = all.filter(x => x.callbackConsent === 'REQUESTED');
    const attempts = eligible.filter(x => x.callbackAttempts.length > 0);
    const connected = eligible.filter(x => x.callbackAttempts.some(a => a.contactedAt));
    const recovered = eligible.filter(x => Boolean(x.recoveredAt));
    const converted = eligible.filter(x => Boolean(x.conversion));
    const responseMinutes = connected.map(x => {
      const first = x.callbackAttempts.filter(a => a.contactedAt).map(a => Date.parse(a.contactedAt)).sort((a, b) => a - b)[0];
      return Math.max(0, (first - Date.parse(x.receivedAt)) / 60000);
    });
    const pending = eligible.filter(x => !x.callbackAttempts.some(a => a.contactedAt) && x.state !== 'CALLBACK_DECLINED' && x.state !== 'INVALID_CONTACT');
    const backlogAges = pending.map(x => Math.max(0, (Date.parse(at) - Date.parse(x.receivedAt)) / 60000));
    return {
      metricsAt: at,
      ingestedMissedCallEvents: all.length,
      callbackRequests: eligible.length,
      callbackDeclined: all.filter(x => x.callbackConsent === 'DECLINED' || x.state === 'CALLBACK_DECLINED').length,
      consentUnknown: all.filter(x => x.callbackConsent === 'UNKNOWN').length,
      callbackAttemptedLeads: attempts.length,
      humanConnectedLeads: connected.length,
      recoveredLeads: recovered.length,
      conversions: converted.length,
      callbackCompletionRate: eligible.length ? connected.length / eligible.length : null,
      responseTimeMinutes: {
        sampleSize: responseMinutes.length,
        median: percentile(responseMinutes, 0.5),
        p90: percentile(responseMinutes, 0.9)
      },
      pendingCallbackLeads: pending.length,
      oldestPendingMinutes: backlogAges.length ? Math.max(...backlogAges) : null
    };
  }

  return {
    ingestMissedCall,
    recordHumanCallback,
    recordConversion,
    snapshotMetrics,
    getEvent: id => leads.has(id) ? structuredClone(leads.get(id)) : null,
    listEvents: () => [...leads.values()].map(x => structuredClone(x))
  };
}

module.exports = { CONSENT, OUTCOMES, createLedger };
