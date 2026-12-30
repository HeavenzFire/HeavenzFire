'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const tombstone = require('../../src/core/tombstone.js');

const keys = crypto.generateKeyPairSync('ed25519');
const commitSha = 'a'.repeat(40);
const recallHash = 'b'.repeat(64);

function make(overrides = {}) {
  const record = {
    tombstoneId: 'tombstone-001',
    commitSha,
    recallHash,
    entrySeq: 7,
    retentionDays: 30,
    ageDays: 30,
    decision: 'purge',
    timestamp: '2026-12-29T11:00:00.000Z',
    ...overrides
  };
  record.signature = tombstone.sign(record, keys.privateKey);
  return record;
}

const options = { publicKey: keys.publicKey };

test('purges at the exact retention boundary with a valid Ed25519 signature', () => {
  const result = tombstone.evaluate(make(), options);
  assert.equal(result.exitCode, 0);
  assert.equal(result.decision, 'purge');
});

test('purges only after the retention period has elapsed', () => {
  assert.equal(tombstone.evaluate(make({ ageDays: 30.25 }), options).exitCode, 0);
});

test('retains below the retention boundary', () => {
  const result = tombstone.evaluate(make({ ageDays: 29.999, decision: 'retain' }), options);
  assert.equal(result.exitCode, 1);
  assert.equal(result.decision, 'retain');
});

test('rejects a signed decision that disagrees with age and retention', () => {
  const record = make({ ageDays: 29, decision: 'purge' });
  assert.equal(tombstone.evaluate(record, options).exitCode, 2);
});

test('rejects a modified or invalid signature', () => {
  const record = make();
  record.signature = Buffer.alloc(64).toString('base64');
  assert.equal(tombstone.evaluate(record, options).exitCode, 2);
});

test('rejects a signature from a different Ed25519 key', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(tombstone.evaluate(make(), { publicKey: other.publicKey }).exitCode, 2);
});

test('rejects malformed hashes, commit SHAs, and sequence numbers', () => {
  assert.equal(tombstone.evaluate(make({ recallHash: 'bad' }), options).exitCode, 2);
  assert.equal(tombstone.evaluate(make({ commitSha: 'bad' }), options).exitCode, 2);
  assert.equal(tombstone.evaluate(make({ entrySeq: 0 }), options).exitCode, 2);
});

test('rejects invalid retention and age values', () => {
  assert.equal(tombstone.evaluate(make({ retentionDays: 0 }), options).exitCode, 2);
  assert.equal(tombstone.evaluate(make({ ageDays: -1 }), options).exitCode, 2);
  const nonFiniteAge = make();
  nonFiniteAge.ageDays = Infinity;
  assert.equal(tombstone.evaluate(nonFiniteAge, options).exitCode, 2);
});

test('rejects unknown fields and invalid timestamps', () => {
  assert.equal(tombstone.evaluate({ ...make(), extra: true }, options).exitCode, 2);
  assert.equal(tombstone.evaluate(make({ timestamp: 'not-a-date' }), options).exitCode, 2);
});

test('canonical payload is stable regardless of object key insertion order', () => {
  const record = make();
  const reordered = Object.fromEntries(Object.entries(record).reverse());
  assert.deepEqual(tombstone.canonicalPayload(record), tombstone.canonicalPayload(reordered));
});

test('CLI exits 0 for purge, 1 for retain, and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tombstone-policy-'));
  try {
    const recordPath = path.join(dir, 'record.json');
    const keyPath = path.join(dir, 'public.pem');
    const cliPath = path.join(__dirname, 'tombstone.cjs');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = record => {
      fs.writeFileSync(recordPath, JSON.stringify(record));
      return spawnSync(process.execPath, [cliPath, recordPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ ageDays: 29, decision: 'retain' })).status, 1);
    fs.writeFileSync(recordPath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cliPath, recordPath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
