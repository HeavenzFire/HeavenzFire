'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DECISION, RESOURCE_URLS, addAwarenessDate, evaluateOutboundStep, localDateKey } = require('../core.js');

const verified = { status: 'verified', refs: ['official-resource-reviewed:2026-12-19'] };
const allowed = (overrides = {}) => evaluateOutboundStep({
  action: 'resource.navigate', destination: RESOURCE_URLS[0], evidence: verified, userApproved: true, ...overrides
});

test('ternary decision values are fixed', () => assert.deepEqual(DECISION, { DENY: -1, ABSTAIN: 0, ALLOW: 1 }));
test('verified allowlisted resource plus explicit click is allowed', () => assert.equal(allowed().decision, 1));
test('missing or unverified evidence abstains', () => {
  assert.equal(allowed({ evidence: { status: 'not_run', refs: [] } }).decision, 0);
  assert.equal(allowed({ evidence: null }).decision, 0);
});
test('missing explicit user approval abstains', () => assert.equal(allowed({ userApproved: false }).decision, 0));
test('PHI outbound is always denied', () => assert.equal(allowed({ containsPHI: true }).decision, -1));
test('payment is always denied', () => assert.equal(allowed({ payment: true }).decision, -1));
test('unknown actions and destinations are denied', () => {
  assert.equal(allowed({ action: 'email.send' }).decision, -1);
  assert.equal(allowed({ destination: 'https://example.com' }).decision, -1);
});
test('verified evidence without references cannot pass', () => {
  assert.equal(allowed({ evidence: { status: 'verified', refs: [] } }).decision, 0);
});
test('local date key uses local calendar components', () => {
  assert.equal(localDateKey(new Date(2026, 11, 19, 23, 45, 0)), '2026-12-19');
});
test('date-only logging deduplicates and sorts without adding notes', () => {
  const dates = addAwarenessDate(['2026-12-18'], new Date(2026, 11, 19));
  assert.deepEqual(dates, ['2026-12-18', '2026-12-19']);
  assert.deepEqual(addAwarenessDate(dates, new Date(2026, 11, 19)), dates);
});
test('date logger rejects non-date entries rather than storing free text', () => {
  assert.throws(() => addAwarenessDate(['symptom: lump']), /YYYY-MM-DD/);
  assert.throws(() => addAwarenessDate('not-an-array'), /array/);
});
test('invalid date object is rejected', () => assert.throws(() => localDateKey(new Date('invalid')), /valid Date/));
test('resource list is nonempty and fixed', () => {
  assert.equal(RESOURCE_URLS.length, 6);
  assert.ok(RESOURCE_URLS.every(url => url.startsWith('https://')));
});
