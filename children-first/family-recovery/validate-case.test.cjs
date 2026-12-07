'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateFamilyRecoveryCase } = require('./validate-case.cjs');

const root = __dirname;
const schema = JSON.parse(fs.readFileSync(path.join(root, 'case.schema.json'), 'utf8'));
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'examples', 'synthetic-case.json'), 'utf8'));

function paidCase() {
  const record = structuredClone(fixture);
  record.status = 'paid_verified';
  record.amounts.remedy_authorized_minor_units = 10000;
  record.amounts.paid_verified_minor_units = 7500;
  record.payment_verification = {
    verified: true,
    verified_at: '2026-03-01T12:00:00Z',
    verification_method: 'synthetic bank confirmation',
    evidence_ref: 'synthetic://payment/001',
    evidence_sha256: 'a'.repeat(64)
  };
  record.events.push({
    event_id: '33333333333333333333333333333333',
    type: 'payment_verified',
    occurred_at: '2026-03-01T12:00:00Z',
    recorded_at: '2026-03-01T12:00:00Z',
    actor_role: 'synthetic_independent_verifier',
    source_refs: ['synthetic://payment/001']
  });
  return record;
}

test('synthetic fixture satisfies family-recovery semantic contract', () => {
  assert.deepEqual(validateFamilyRecoveryCase(fixture), []);
});

test('schema closes the top-level and event object shapes', () => {
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.$defs.event.additionalProperties, false);
  assert.deepEqual(schema.required, ['case_id', 'jurisdiction', 'program', 'status', 'created_at', 'events']);
  assert.equal(schema.properties.case_id.pattern, '^[a-f0-9]{32}$');
  assert.equal(schema.$defs.event.properties.notes.maxLength, 1000);
  assert.equal(schema.$defs.event.properties.source_refs.items.maxLength, 500);
});

test('rejects malformed case and event identifiers and duplicate event identifiers', () => {
  const record = structuredClone(fixture);
  record.case_id = 'family-123';
  record.events[1].event_id = record.events[0].event_id;
  const errors = validateFamilyRecoveryCase(record).join('\n');
  assert.match(errors, /case_id/);
  assert.match(errors, /event_id must be unique/);
});

test('rejects unsupported status values and oversized notes', () => {
  const record = structuredClone(fixture);
  record.status = 'payment_done';
  record.events[0].notes = 'x'.repeat(1001);
  const errors = validateFamilyRecoveryCase(record).join('\n');
  assert.match(errors, /status/);
  assert.match(errors, /notes exceeds/);
});

test('does not permit paid_verified based on status or amount alone', () => {
  const record = structuredClone(fixture);
  record.status = 'paid_verified';
  record.amounts.remedy_authorized_minor_units = 10000;
  record.amounts.paid_verified_minor_units = 10000;
  const errors = validateFamilyRecoveryCase(record).join('\n');
  assert.match(errors, /verified=true/);
  assert.match(errors, /verification timestamp/);
  assert.match(errors, /verification method/);
  assert.match(errors, /evidence reference/);
  assert.match(errors, /SHA-256/);
  assert.match(errors, /payment_verified event/);
});

test('accepts a fully evidenced synthetic payment within the authorized amount', () => {
  assert.deepEqual(validateFamilyRecoveryCase(paidCase()), []);
});

test('rejects payment above authorized amount and invalid digest', () => {
  const record = paidCase();
  record.amounts.paid_verified_minor_units = 10001;
  record.payment_verification.evidence_sha256 = 'not-a-digest';
  const errors = validateFamilyRecoveryCase(record).join('\n');
  assert.match(errors, /not exceed/);
  assert.match(errors, /SHA-256/);
});

test('rejects a paid_verified event without an evidence reference', () => {
  const record = paidCase();
  record.events.at(-1).source_refs = [];
  assert.match(validateFamilyRecoveryCase(record).join('\n'), /payment_verified event/);
});
