'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLedger } = require('../src/ledger.cjs');

const T0 = '2026-12-20T10:00:00.000Z';
const T1 = '2026-12-20T10:05:00.000Z';
const T2 = '2026-12-20T10:12:00.000Z';
const T3 = '2026-12-20T11:00:00.000Z';

function event(overrides = {}) {
  return {
    tenantId: 'office-a',
    eventId: 'event-1',
    providerEventId: 'provider-1',
    channel: 'INBOUND_VOICE',
    receivedAt: T0,
    callbackConsent: 'REQUESTED',
    consentCapturedAt: T0,
    consentDisclosureVersion: 'callback-v1',
    contactToken: 'vault-token:opaque-001',
    ...overrides
  };
}
function callback(overrides = {}) {
  return {
    eventId: 'event-1',
    attemptId: 'attempt-1',
    actorId: 'staff-7',
    attemptedAt: T1,
    outcome: 'RECONNECTED_QUALIFIED',
    contactedAt: T2,
    humanConfirmedQualifiedIntent: true,
    evidenceRef: 'office-log:case-88',
    ...overrides
  };
}

test('requested callback creates eligible queue item with opaque contact token only', () => {
  const ledger = createLedger();
  const result = ledger.ingestMissedCall(event());
  assert.equal(result.accepted, true);
  assert.equal(result.event.state, 'CALLBACK_QUEUED');
  assert.equal(result.event.contactToken, 'vault-token:opaque-001');
  assert.equal(ledger.snapshotMetrics(T3).callbackRequests, 1);
});

test('declined callback is suppressed and does not retain contact token', () => {
  const ledger = createLedger();
  const result = ledger.ingestMissedCall(event({callbackConsent:'DECLINED',contactToken:undefined,consentCapturedAt:undefined,consentDisclosureVersion:undefined}));
  assert.equal(result.event.state, 'SUPPRESSED');
  assert.equal(result.event.contactToken, null);
  assert.throws(() => ledger.recordHumanCallback(callback()), /callback_not_authorized/);
  assert.equal(ledger.snapshotMetrics(T3).callbackRequests, 0);
  assert.equal(ledger.snapshotMetrics(T3).callbackDeclined, 1);
});

test('unknown callback permission abstains and cannot enter callback queue', () => {
  const ledger = createLedger();
  const result = ledger.ingestMissedCall(event({callbackConsent:'UNKNOWN',contactToken:undefined,consentCapturedAt:undefined,consentDisclosureVersion:undefined}));
  assert.equal(result.event.state, 'REVIEW_REQUIRED');
  assert.equal(result.event.contactToken, null);
  assert.throws(() => ledger.recordHumanCallback(callback()), /callback_not_authorized/);
  assert.equal(ledger.snapshotMetrics(T3).consentUnknown, 1);
});

test('provider event replay is idempotent and does not inflate event counts', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  const duplicate = ledger.ingestMissedCall(event({eventId:'event-replay'}));
  assert.equal(duplicate.duplicate, true);
  assert.equal(ledger.snapshotMetrics(T3).ingestedMissedCallEvents, 1);
});

test('duplicate callback attempt ID is idempotent', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  ledger.recordHumanCallback(callback());
  const duplicate = ledger.recordHumanCallback(callback());
  assert.equal(duplicate.duplicate, true);
  assert.equal(ledger.getEvent('event-1').callbackAttempts.length, 1);
});

test('recovered lead requires a two-way human connection, human qualification and evidence', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  assert.throws(() => ledger.recordHumanCallback(callback({humanConfirmedQualifiedIntent:false})), /humanConfirmedQualifiedIntent/);
  assert.throws(() => ledger.recordHumanCallback(callback({evidenceRef:''})), /evidenceRef/);
  assert.equal(ledger.snapshotMetrics(T3).recoveredLeads, 0);
  const result = ledger.recordHumanCallback(callback());
  assert.equal(result.event.state, 'RECOVERED');
  assert.equal(ledger.snapshotMetrics(T3).recoveredLeads, 1);
  assert.equal(ledger.snapshotMetrics(T3).humanConnectedLeads, 1);
});

test('conversion is a separate human-evidenced event and cannot be inferred from recovery', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  ledger.recordHumanCallback(callback());
  assert.equal(ledger.snapshotMetrics(T3).conversions, 0);
  ledger.recordConversion({eventId:'event-1',conversionId:'sale-1',actorId:'staff-7',convertedAt:T3,evidenceRef:'office-invoice:inv-4'});
  assert.equal(ledger.snapshotMetrics(T3).conversions, 1);
  assert.equal(ledger.recordConversion({eventId:'event-1',conversionId:'sale-1',actorId:'staff-7',convertedAt:T3,evidenceRef:'office-invoice:inv-4'}).duplicate, true);
});

test('metrics report connected-only response time and outstanding backlog separately', () => {
  const ledger = createLedger({now:()=>T3});
  ledger.ingestMissedCall(event());
  ledger.ingestMissedCall(event({eventId:'event-2',providerEventId:'provider-2',contactToken:'vault-token:opaque-002',receivedAt:T1,consentCapturedAt:T1}));
  ledger.recordHumanCallback(callback({attemptedAt:T1,contactedAt:T2}));
  const m = ledger.snapshotMetrics(T3);
  assert.equal(m.callbackRequests, 2);
  assert.equal(m.humanConnectedLeads, 1);
  assert.equal(m.callbackCompletionRate, 0.5);
  assert.equal(m.responseTimeMinutes.sampleSize, 1);
  assert.equal(m.responseTimeMinutes.median, 12);
  assert.equal(m.pendingCallbackLeads, 1);
  assert.equal(m.oldestPendingMinutes, 55);
});

test('raw personal, health, legal and financial fields are rejected', () => {
  const ledger = createLedger();
  assert.throws(() => ledger.ingestMissedCall({...event(),phoneNumber:'+15555550123'}), /phoneNumber is prohibited/);
  assert.throws(() => ledger.ingestMissedCall({...event(),transcript:'caller says...'}), /transcript is prohibited/);
  assert.throws(() => ledger.ingestMissedCall({...event(),diagnosis:'...'}), /diagnosis is prohibited/);
  assert.throws(() => ledger.ingestMissedCall({...event(),ssn:'...'}), /ssn is prohibited/);
});

test('callback timestamps and event identity are validated', () => {
  const ledger = createLedger();
  assert.throws(() => ledger.ingestMissedCall(event({receivedAt:'not-a-date'})), /receivedAt/);
  assert.throws(() => ledger.ingestMissedCall(event({channel:'SMS'})), /channel/);
  ledger.ingestMissedCall(event());
  assert.throws(() => ledger.recordHumanCallback(callback({contactedAt:T0,attemptedAt:T2})), /cannot precede/);
  assert.throws(() => ledger.ingestMissedCall(event({eventId:'event-1',providerEventId:'provider-other'})), /eventId_conflict/);
});

test('callback withdrawal suppresses subsequent attempts', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  ledger.recordHumanCallback(callback({outcome:'CALLBACK_DECLINED',contactedAt:T2,humanConfirmedQualifiedIntent:undefined,evidenceRef:undefined}));
  assert.equal(ledger.getEvent('event-1').state, 'CALLBACK_DECLINED');
  assert.equal(ledger.snapshotMetrics(T3).humanConnectedLeads, 1);
  assert.throws(() => ledger.recordHumanCallback(callback({attemptId:'attempt-2',outcome:'NO_ANSWER',contactedAt:undefined,humanConfirmedQualifiedIntent:undefined,evidenceRef:undefined})), /callback_suppressed/);
});

test('metrics on an empty ledger return null rates rather than fabricated zero rates', () => {
  const m = createLedger().snapshotMetrics(T3);
  assert.equal(m.callbackCompletionRate, null);
  assert.equal(m.responseTimeMinutes.median, null);
  assert.equal(m.pendingCallbackLeads, 0);
});

test('one ledger instance cannot mix tenant records', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  assert.throws(() => ledger.ingestMissedCall(event({eventId:'event-other',providerEventId:'provider-other',tenantId:'office-b'})), /tenant_scope_mismatch/);
});

test('callback attempt cannot predate the missed-call event', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  assert.throws(() => ledger.recordHumanCallback(callback({attemptedAt:'2026-12-20T09:59:00.000Z'})), /attemptedAt cannot precede receivedAt/);
});

test('contact token cannot be a raw phone number', () => {
  const ledger = createLedger();
  assert.throws(() => ledger.ingestMissedCall(event({contactToken:'+15555550123'})), /opaque, not a phone number/);
});

test('recovered lead cannot be counted through later duplicate callback attempts', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  ledger.recordHumanCallback(callback());
  assert.throws(() => ledger.recordHumanCallback(callback({attemptId:'attempt-2',outcome:'NO_ANSWER',contactedAt:undefined,humanConfirmedQualifiedIntent:undefined,evidenceRef:undefined})), /lead_already_recovered/);
});

test('invalid contact is terminal and removed from the pending callback backlog', () => {
  const ledger = createLedger();
  ledger.ingestMissedCall(event());
  ledger.recordHumanCallback(callback({outcome:'INVALID_CONTACT',contactedAt:undefined,humanConfirmedQualifiedIntent:undefined,evidenceRef:undefined}));
  assert.equal(ledger.getEvent('event-1').state, 'INVALID_CONTACT');
  assert.equal(ledger.snapshotMetrics(T3).pendingCallbackLeads, 0);
  assert.throws(() => ledger.recordHumanCallback(callback({attemptId:'attempt-2',outcome:'NO_ANSWER',contactedAt:undefined,humanConfirmedQualifiedIntent:undefined,evidenceRef:undefined})), /callback_suppressed_invalid_contact/);
});
