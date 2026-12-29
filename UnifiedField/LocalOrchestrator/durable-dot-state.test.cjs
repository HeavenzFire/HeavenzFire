'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDurableDotState } = require('./durable-dot-state.cjs');

test('WAL and snapshot restore terminal receipts and unfinished leases after restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dot-state-'));
  try {
    let state = createDurableDotState({ dir });
    assert.throws(() => createDurableDotState({ dir }), /writer_already_active/);
    state.append('assigned', 'dot-a', { attempt: 1, leaseToken: 'old' });
    state.append('completed', 'dot-b', { receipt: { dotId: 'dot-b', signature: 'signed-b' } });
    state.snapshot();
    state.close();

    fs.appendFileSync(path.join(dir, 'dots.wal.jsonl'), '{"torn":');
    state = createDurableDotState({ dir });
    assert.deepEqual([...state.completedIds()], ['dot-b']);
    assert.equal(state.get('dot-a').state, 'running');
    assert.equal(state.get('dot-a').attempts, 1);
    assert.equal(state.getTerminal('dot-b').signature, 'signed-b');

    state.append('requeued', 'dot-a', { reason: 'orchestrator_restart' });
    state.append('assigned', 'dot-a', { attempt: 2, leaseToken: 'new' });
    const receipt = { dotId: 'dot-a', signature: 'signed-a' };
    state.append('completed', 'dot-a', { receipt });
    assert.deepEqual(state.append('completed', 'dot-a', { receipt }), { duplicate: true, dotId: 'dot-a' });
    assert.throws(() => state.append('completed', 'dot-a', { receipt: { dotId: 'dot-a', signature: 'conflict' } }), /conflicting_terminal/);
    assert.equal(state.stats().completed, 2);
    state.snapshot();
    state.close();

    state = createDurableDotState({ dir });
    assert.equal(state.stats().completed, 2);
    assert.equal(state.get('dot-a').state, 'completed');
    assert.equal(state.stats().running, 0);
    state.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stale writer lock is recovered only when the recorded PID is absent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dot-stale-lock-'));
  try {
    fs.writeFileSync(path.join(dir, 'writer.lock'), JSON.stringify({ pid: 2147483647 }));
    const state = createDurableDotState({ dir });
    state.append('assigned', 'dot-recovered', { attempt: 1 });
    assert.equal(state.get('dot-recovered').state, 'running');
    state.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot tampering and unsafe Dot identifiers fail closed without appending WAL data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dot-state-security-'));
  try {
    let state = createDurableDotState({ dir });
    state.append('assigned', 'safe-dot-1', { attempt: 1 });
    state.snapshot();
    state.close();
    const snapshotPath = path.join(dir, 'dots.snapshot.json');
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    snapshot.records[0][1].state = 'completed';
    fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));
    assert.throws(() => createDurableDotState({ dir }), /snapshot_integrity_failure/);
    state = createDurableDotState({ dir: path.join(dir, 'clean') });
    assert.throws(() => state.append('assigned', '../escape', { attempt: 1 }), /event_invalid/);
    assert.equal(fs.existsSync(path.join(dir, 'clean', 'dots.wal.jsonl')), false);
    state.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('legacy v1 snapshot is validated and atomically migrated to checksummed v2 on open', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dot-state-v1-migrate-'));
  try {
    const snapshotPath = path.join(dir, 'dots.snapshot.json');
    const legacy = {
      schema: 'heavenzfire.dot-state.snapshot.v1',
      sequence: 7,
      previousHash: 'a'.repeat(64),
      records: [
        ['legacy-running', { state: 'running', attempts: 2, lease: { leaseToken: 'legacy-token' } }],
        ['legacy-done', { state: 'completed', attempts: 1, lease: null }]
      ],
      terminal: [['legacy-done', { dotId: 'legacy-done', signature: 'legacy-receipt' }]],
      writtenAt: '2026-01-01T00:00:00.000Z'
    };
    fs.writeFileSync(snapshotPath, JSON.stringify(legacy));
    const state = createDurableDotState({ dir });
    assert.equal(state.get('legacy-running').state, 'running');
    assert.equal(state.get('legacy-running').attempts, 2);
    assert.equal(state.getTerminal('legacy-done').signature, 'legacy-receipt');
    const migrated = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    assert.equal(migrated.schema, 'heavenzfire.dot-state.snapshot.v2');
    assert.equal(migrated.migratedFrom, 'heavenzfire.dot-state.snapshot.v1');
    const { checksum, ...payload } = migrated;
    const crypto = require('node:crypto');
    assert.equal(checksum, crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    assert.equal(state.stats().sequence, 7);
    state.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('malformed legacy v1 snapshot is rejected without being rewritten', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-dot-state-v1-invalid-'));
  try {
    const snapshotPath = path.join(dir, 'dots.snapshot.json');
    const legacy = {
      schema: 'heavenzfire.dot-state.snapshot.v1', sequence: 1,
      previousHash: 'b'.repeat(64),
      records: [['../escape', { state: 'running', attempts: 1 }]],
      terminal: [], writtenAt: new Date().toISOString()
    };
    const original = JSON.stringify(legacy);
    fs.writeFileSync(snapshotPath, original);
    assert.throws(() => createDurableDotState({ dir }), /snapshot_record_invalid/);
    assert.equal(fs.readFileSync(snapshotPath, 'utf8'), original);
    fs.rmSync(path.join(dir, 'writer.lock'), { force: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
