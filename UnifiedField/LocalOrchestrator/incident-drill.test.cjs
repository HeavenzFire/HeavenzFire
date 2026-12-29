'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runIncidentDrills } = require('./incident-drill.cjs');

test('all five incident drills recover every committed record', () => {
  const report = runIncidentDrills();
  assert.equal(report.scenarios.length, 5);
  assert.deepEqual(report.scenarios.map(x => x.name), ['runner_outage', 'corrupt_wal', 'key_compromise', 'quota_exhaustion', 'divergence']);
  assert.equal(report.totalLostCommitted, 0);
  assert.ok(report.scenarios.every(x => x.passed && x.lostCommitted === 0));
});

test('incident drill report is byte-for-byte deterministic', () => {
  const a = runIncidentDrills();
  const b = runIncidentDrills();
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.reportSha256, b.reportSha256);
});

test('WAL recovery implementation retains all committed records through compaction', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createWalCompactor } = require('./wal-compaction.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-incident-wal-'));
  const filePath = path.join(dir, 'incident.jsonl');
  try {
    const wal = createWalCompactor({ filePath, compactRecords: 4 });
    for (let i = 1; i <= 50; i++) wal.append({ id: 'durable-' + i, sequence: i });
    const restored = createWalCompactor({ filePath }).recover();
    assert.equal(restored.sequence, 50);
    assert.equal(restored.records.length, 50);
    assert.equal(new Set(restored.records.map(x => x.id)).size, 50);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
