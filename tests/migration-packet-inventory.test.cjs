'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const packetPath = path.join(__dirname, '..', 'MIGRATION', '2026-12-13', 'inventory.json');
const packet = JSON.parse(fs.readFileSync(packetPath, 'utf8'));

test('migration packet declares the expected schema and blocked intake state', () => {
  assert.equal(packet.schema, 'heavenzfire.migration-intake.v1');
  assert.equal(packet.packet, 'HF-UNIFIED-FIELD-20261213-V3');
  assert.equal(packet.source_workspace_export_available, false);
  assert.equal(packet.migration_status, 'intake_only_source_packet_required');
  assert.equal(packet.claims_are_not_verifications, true);
});

test('all fourteen requested items are represented exactly once', () => {
  assert.equal(packet.items.length, 14);
  const ids = packet.items.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of packet.items) {
    assert.equal(typeof item.requested_state, 'string');
    assert.ok(item.requested_state.length > 0);
    assert.ok(['existing_related_code', 'external_source_candidate', 'reported_only', 'not_found_in_target_search'].includes(item.status));
    assert.ok(Array.isArray(item.source_packet_required));
    assert.ok(item.source_packet_required.length > 0);
  }
});

test('reported numeric claims remain explicitly unverified', () => {
  const ids = new Set([
    'unified-field-registry30',
    'record-integrity-packet42-ledger-seq11',
    'cookieless11',
    'cumulative236-519',
    'impossible7',
    'consolidation12-threads'
  ]);
  for (const item of packet.items.filter(item => ids.has(item.id))) {
    assert.equal(item.metric_verified, false, item.id);
  }
});

test('no source item is marked migrated without an imported source packet', () => {
  assert.ok(packet.items.every(item => item.status !== 'migrated'));
});


test('follow-up integration evidence does not falsely mark the source workspace migrated', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'MIGRATION', '2026-12-13', 'README.md'), 'utf8');
  assert.match(readme, /PR #334/);
  assert.match(readme, /not evidence that the unavailable source workspace was exported or completely migrated/);
  assert.match(readme, /No item in the 14-item inventory has been marked migrated/);
  assert.equal(packet.source_workspace_export_available, false);
  assert.equal(packet.migration_status, 'intake_only_source_packet_required');
});
