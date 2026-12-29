'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createSnapshot, readSnapshot, readStore, restoreSnapshot, rollbackRestore } = require('./snapshot-restore.cjs');
const SOURCE = '1e77dfd98ce57def8a8322a19a67be36a5fa6f0e';
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-snapshot-'));
  return { root, snapshotPath: path.join(root, 'state.snapshot.json'), storePath: path.join(root, 'active-store'), cleanup() { fs.rmSync(root, { recursive: true, force: true }); } };
}
function sample(count) { return Array.from({ length: count }, (_, i) => ({ id: 'entry-' + i, value: i, group: i % 17 })); }
test('10k entries restore with zero loss or duplicates and verified manifest', () => {
  const f = fixture();
  try {
    const state = sample(10000), created = createSnapshot({ snapshotPath: f.snapshotPath, state, sequence: 10000, sourceCommit: SOURCE });
    const snapshot = readSnapshot(f.snapshotPath);
    assert.equal(snapshot.manifest.schemaVersion, 1); assert.equal(snapshot.manifest.sequence, 10000); assert.equal(snapshot.manifest.sourceCommit, SOURCE); assert.ok(snapshot.manifest.checksum);
    const restored = restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath }), actual = readStore(f.storePath);
    assert.equal(actual.sequence, 10000); assert.equal(actual.state.length, 10000); assert.equal(new Set(actual.state.map(x => x.id)).size, 10000);
    assert.equal(restored.stateHash, snapshot.manifest.stateHash); assert.equal(created.manifest.stateHash, actual.stateHash);
  } finally { f.cleanup(); }
});
test('100 restores of the same snapshot produce the identical state hash', () => {
  const f = fixture();
  try {
    createSnapshot({ snapshotPath: f.snapshotPath, state: sample(1000), sequence: 1000, sourceCommit: SOURCE });
    const hashes = [];
    for (let i = 0; i < 100; i++) hashes.push(restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath }).stateHash);
    assert.equal(new Set(hashes).size, 1); assert.equal(readStore(f.storePath).stateHash, hashes[0]);
  } finally { f.cleanup(); }
});
test('corrupt and incompatible snapshots are rejected before activation', () => {
  const f = fixture();
  try {
    createSnapshot({ snapshotPath: f.snapshotPath, state: [{ id: 'safe' }], sequence: 1, sourceCommit: SOURCE });
    restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath });
    const before = readStore(f.storePath), raw = fs.readFileSync(f.snapshotPath, 'utf8');
    fs.writeFileSync(f.snapshotPath, raw.replace('"safe"', '"tampered"'));
    assert.throws(() => restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath }), /snapshot_(state_hash|checksum)_mismatch/);
    assert.deepEqual(readStore(f.storePath), before);
    fs.writeFileSync(f.snapshotPath, raw.replace('"schemaVersion":1', '"schemaVersion":99'));
    assert.throws(() => restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath }), /snapshot_schema_incompatible/);
    assert.deepEqual(readStore(f.storePath), before);
  } finally { f.cleanup(); }
});
test('rollback atomically restores the previous active store', () => {
  const f = fixture();
  try {
    createSnapshot({ snapshotPath: f.snapshotPath, state: [{ id: 'old' }], sequence: 1, sourceCommit: SOURCE });
    restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath });
    const oldHash = readStore(f.storePath).stateHash, nextPath = path.join(f.root, 'next.snapshot.json');
    createSnapshot({ snapshotPath: nextPath, state: [{ id: 'new' }], sequence: 2, sourceCommit: SOURCE });
    const activated = restoreSnapshot({ snapshotPath: nextPath, storePath: f.storePath });
    assert.notEqual(readStore(f.storePath).stateHash, oldHash);
    const rollback = rollbackRestore({ storePath: f.storePath, rollbackPath: activated.rollbackPath });
    assert.equal(rollback.stateHash, oldHash); assert.equal(readStore(f.storePath).state[0].id, 'old');
  } finally { f.cleanup(); }
});
test('restore latency reports median and p95 for 10k entries', () => {
  const f = fixture();
  try {
    createSnapshot({ snapshotPath: f.snapshotPath, state: sample(10000), sequence: 10000, sourceCommit: SOURCE });
    const durations = [];
    for (let i = 0; i < 20; i++) { const start = process.hrtime.bigint(); restoreSnapshot({ snapshotPath: f.snapshotPath, storePath: f.storePath }); durations.push(Number(process.hrtime.bigint() - start) / 1e6); }
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
    const median = (durations[9] + durations[10]) / 2;
    console.log('RESTORE_LATENCY_10K_MS ' + JSON.stringify({ samples: durations.length, median, p95 }));
    assert.ok(Number.isFinite(p95) && p95 >= 0); assert.ok(Number.isFinite(median));
  } finally { f.cleanup(); }
});
