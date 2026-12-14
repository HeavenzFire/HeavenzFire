'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendEvidence } = require('../FieldCore/evidence-ledger.cjs');
const { SCHEMA, EVENT_NAMES, LocalAggregateAnalytics, projectLedgerEntries, projectEvidenceLedger } = require('./local-aggregate-analytics.cjs');

test('records only fixed event counters at UTC-day granularity', () => {
  const analytics = new LocalAggregateAnalytics();
  analytics.record('task_completed', '2026-12-14T23:30:00-06:00');
  analytics.record('task_completed', '2026-12-15T02:00:00Z');
  analytics.record('policy_denied', '2026-12-15T03:00:00Z');
  const result = analytics.snapshot();
  assert.equal(result.schema, SCHEMA);
  assert.equal(result.days['2026-12-15'].task_completed, 2);
  assert.equal(result.totals.policy_denied, 1);
  assert.deepEqual(Object.keys(result.days), ['2026-12-15']);
});
test('rejects arbitrary names and invalid timestamps', () => {
  const analytics = new LocalAggregateAnalytics();
  assert.throws(() => analytics.record('user_id:123', '2026-12-14T00:00:00Z'), /allowlist/);
  assert.throws(() => analytics.record('task_completed', 'not-a-date'), /valid date/);
});
test('snapshot round-trip validates schema and counter bounds', () => {
  const original = new LocalAggregateAnalytics();
  original.record('cache_hit', '2026-12-14T00:00:00Z');
  assert.deepEqual(LocalAggregateAnalytics.fromSnapshot(original.snapshot()).snapshot(), original.snapshot());
  const invalid = original.snapshot(); invalid.days['2026-12-14'].cache_hit = -1;
  assert.throws(() => LocalAggregateAnalytics.fromSnapshot(invalid), /non-negative/);
  const invalidDay = original.snapshot(); invalidDay.days['2026-99-99'] = invalidDay.days['2026-12-14']; delete invalidDay.days['2026-12-14'];
  assert.throws(() => LocalAggregateAnalytics.fromSnapshot(invalidDay), /invalid aggregate day/);
});
test('ledger projection drops task identifiers, actors, summaries, and unknown event kinds', () => {
  const projected = projectLedgerEntries([
    { schema: 'heavenzfire.evidence-ledger.v1', event: { kind: 'task_completed', observedAt: '2026-12-14T10:00:00Z', taskId: 'private-task', actor: 'private-actor', summary: 'sensitive free text' } },
    { schema: 'heavenzfire.evidence-ledger.v1', event: { kind: 'user_profile_viewed', observedAt: '2026-12-14T10:00:00Z', taskId: 'private-task' } }
  ]);
  assert.equal(projected.totals.task_completed, 1);
  assert.equal(JSON.stringify(projected).includes('private'), false);
  assert.equal(Object.keys(projected.totals).length, EVENT_NAMES.length);
  assert.throws(() => projectLedgerEntries([{ schema: 'heavenzfire.evidence-ledger.v1', event: { kind: 'task_completed' } }]), /require observedAt/);
});
test('file projection verifies the source hash chain before projecting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-analytics-'));
  const ledger = path.join(dir, 'events.jsonl');
  try {
    appendEvidence(ledger, { taskId: 't1', kind: 'task_completed', summary: 'bounded event', observedAt: '2026-12-14T10:00:00Z' });
    appendEvidence(ledger, { taskId: 't2', kind: 'private_kind', summary: 'ignored', observedAt: '2026-12-14T11:00:00Z' });
    assert.equal(projectEvidenceLedger(ledger).totals.task_completed, 1);
    fs.appendFileSync(ledger, '{"tampered":true}\n');
    assert.throws(() => projectEvidenceLedger(ledger), /Unsupported evidence ledger schema/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('analytics implementation has no network, browser identity, or tracking APIs', () => {
  const source = fs.readFileSync(path.join(__dirname, 'local-aggregate-analytics.cjs'), 'utf8');
  assert.doesNotMatch(source, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|navigator|localStorage|sessionStorage|indexedDB)\b/i);
});
