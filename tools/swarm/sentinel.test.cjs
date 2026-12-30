'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build, evaluate, sha256 } = require('../../src/core/drift-sentinel.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  epilogueHash: 'b'.repeat(64),
  driftHash: 'c'.repeat(64),
  driftScore: 0.03,
  quorumHealth: 0.80,
  errorRate: 0.005,
  timestamp: '2026-12-29T04:39:00.000Z'
};

function make(overrides = {}) {
  return build({ ...base, ...overrides }, pair.privateKey);
}

test('builds deterministic v1 identity and verifies Ed25519 signature', () => {
  const report = make();
  assert.equal(report.sentinelId, sha256({ ...base, decision: 'healthy' }));
  assert.equal(evaluate(report, pair.publicKey).exitCode, 0);
  assert.deepEqual(report, make());
});

test('healthy boundary values are inclusive', () => {
  assert.equal(evaluate(make({
    driftScore: 0.05, quorumHealth: 0.67, errorRate: 0.01
  }), pair.publicKey).exitCode, 0);
});

test('alerts on strict drift, error-rate, and quorum thresholds', () => {
  assert.equal(evaluate(make({ driftScore: 0.100001 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ errorRate: 0.050001 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ quorumHealth: 0.67 }), pair.publicKey).exitCode, 0);
  assert.equal(evaluate(make({ quorumHealth: 0.669 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ quorumHealth: 0.66 }), pair.publicKey).exitCode, 1);
});

test('holds in the intermediate degraded band', () => {
  assert.equal(evaluate(make({ driftScore: 0.075 }), pair.publicKey).exitCode, 1);
  assert.equal(evaluate(make({ errorRate: 0.02 }), pair.publicKey).exitCode, 1);
});

test('rejects tampering, invalid signatures, mismatched commits and identities', () => {
  const report = make();
  assert.equal(evaluate({ ...report, driftScore: 0.9 }, pair.publicKey).exitCode, 2);
  assert.equal(evaluate({ ...report, signature: 'not-base64' }, pair.publicKey).exitCode, 2);
  assert.equal(evaluate({ ...report, sentinelId: 'd'.repeat(64) }, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(report, pair.publicKey, { expectedCommitSha: 'e'.repeat(40) }).exitCode, 2);
});

test('rejects malformed fields, unknown fields and decision mismatch', () => {
  const badHash = make(); badHash.driftHash = 'bad';
  const badQuorum = make(); badQuorum.quorumHealth = 2;
  assert.equal(evaluate(badHash, pair.publicKey).exitCode, 2);
  assert.equal(evaluate(badQuorum, pair.publicKey).exitCode, 2);
  assert.equal(evaluate({ ...make(), extra: true }, pair.publicKey).exitCode, 2);
  const report = make();
  assert.equal(evaluate({ ...report, decision: 'alert' }, pair.publicKey).exitCode, 2);
  assert.throws(() => make({ decision: 'unknown' }), /sentinel_report_invalid/);
});

test('CLI returns 0 healthy, 1 alert, and 2 invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-'));
  try {
    const recordPath = path.join(dir, 'record.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, pair.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = report => {
      fs.writeFileSync(recordPath, JSON.stringify(report));
      return spawnSync(process.execPath, [
        path.join(__dirname, 'sentinel.cjs'),
        '--record', recordPath, '--public-key', keyPath
      ], { encoding: 'utf8' });
    };
    assert.equal(run(make()).status, 0);
    assert.equal(run(make({ driftScore: 0.11 })).status, 1);
    assert.equal(run({ malformed: true }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
