'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build, evaluate, sha256 } = require('../../src/core/incident-dispatch.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  sentinelHash: 'b'.repeat(64),
  promotionHash: 'c'.repeat(64),
  severity: 0.25,
  timestamp: '2026-12-29T04:41:00.000Z'
};

function make(overrides = {}) {
  return build({ ...base, ...overrides }, pair.privateKey);
}

test('builds canonical IncidentDispatch v1 identity and verifies Ed25519', () => {
  const record = make();
  assert.equal(record.dispatchId, sha256({
    commitSha: base.commitSha,
    sentinelHash: base.sentinelHash,
    promotionHash: base.promotionHash,
    severity: base.severity,
    action: 'none',
    decision: 'dispatch',
    timestamp: base.timestamp
  }));
  assert.equal(evaluate(record, { publicKey: pair.publicKey }).exitCode, 0);
  assert.deepEqual(record, make());
});

test('severity thresholds select none, page, and rollback actions', () => {
  assert.equal(make({ severity: 0.499999 }).action, 'none');
  assert.equal(make({ severity: 0.50 }).action, 'page');
  assert.equal(make({ severity: 0.799999 }).action, 'page');
  assert.equal(make({ severity: 0.80 }).action, 'rollback');
  assert.equal(make({ severity: 1 }).action, 'rollback');
});

test('dispatches signed page and none decisions without rollback', () => {
  assert.equal(evaluate(make({ severity: 0.50 }), { publicKey: pair.publicKey }).action, 'page');
  assert.equal(evaluate(make({ severity: 0.79 }), { publicKey: pair.publicKey }).exitCode, 0);
  assert.equal(evaluate(make({ severity: 0.49 }), { publicKey: pair.publicKey }).action, 'none');
});

test('rollback requires severity at least 0.80 and verified hashes and signature', () => {
  const record = make({ severity: 0.80 });
  assert.equal(evaluate(record, { publicKey: pair.publicKey }).action, 'rollback');
  assert.equal(evaluate({ ...record, signature: 'not-base64' }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
  assert.equal(evaluate({ ...record, sentinelHash: 'd'.repeat(64) }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
  assert.equal(evaluate({ ...record, promotionHash: 'bad' }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
  assert.equal(evaluate(make({ severity: 0.799999 }), {
    publicKey: pair.publicKey
  }).action, 'page');
});

test('rejects tampering, mismatched commits, unknown fields and invalid severity', () => {
  const record = make();
  assert.equal(evaluate({ ...record, severity: 0.9 }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
  assert.equal(evaluate(record, {
    publicKey: pair.publicKey, expectedCommitSha: 'e'.repeat(40)
  }).exitCode, 2);
  assert.equal(evaluate({ ...record, extra: true }, {
    publicKey: pair.publicKey
  }).exitCode, 2);
  assert.throws(() => make({ severity: 1.1 }), /incident_dispatch_invalid/);
  assert.throws(() => make({ severity: -0.1 }), /incident_dispatch_invalid/);
});

test('a valid signed hold returns exit code 1 without dispatching', () => {
  const held = build({ ...base, severity: 0.95, decision: 'hold' }, pair.privateKey);
  const outcome = evaluate(held, { publicKey: pair.publicKey });
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.decision, 'hold');
});

test('rejects non-Ed25519 signing keys', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => build(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI returns 0 dispatch, 1 hold, and 2 invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-dispatch-'));
  try {
    const recordPath = path.join(dir, 'record.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, pair.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = record => {
      fs.writeFileSync(recordPath, JSON.stringify(record));
      return spawnSync(process.execPath, [
        path.join(__dirname, 'dispatch.cjs'),
        '--record', recordPath, '--public-key', keyPath
      ], { encoding: 'utf8' });
    };
    assert.equal(run(make({ severity: 0.80 })).status, 0);
    assert.equal(run(make({ severity: 0.50 })).status, 0);
    assert.equal(run({ malformed: true }).status, 2);
    assert.equal(spawnSync(process.execPath, [
      path.join(__dirname, 'dispatch.cjs'), '--record'
    ], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
