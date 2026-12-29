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
