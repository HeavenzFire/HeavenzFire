'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VERSION, canonicalPayload, signReport, evaluate } =
  require('../../src/core/heartbeat-monitor.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  commitSha: 'a'.repeat(40),
  closureHash: 'b'.repeat(64),
  activeDots: 10000,
  missedBeats: 2,
  decision: 'healthy',
  timestamp: '2026-12-29T11:15:00.000Z'
};

function signed(overrides = {}) {
  const input = { ...base, ...overrides };
  if (!Object.prototype.hasOwnProperty.call(overrides, 'decision')) {
    input.decision = input.missedBeats > 2 ? 'alert' : 'healthy';
  }
  return signReport(input, keys.privateKey);
}

const options = { publicKey: keys.publicKey };

test('signs canonical HeartbeatReport v1 and verifies healthy inclusive boundaries', () => {
  const report = signed();
  assert.equal(VERSION, 'HeartbeatReport v1');
  assert.match(report.heartbeatId, /^[a-f0-9]{64}$/);
  assert.match(canonicalPayload(report).toString('utf8'), /^\{"version":"HeartbeatReport v1"/);
  const result = evaluate(report, options);
  assert.equal(result.decision, 'healthy');
  assert.equal(result.exitCode, 0);
  assert.equal(result.activeDots, 10000);
  assert.equal(result.missedBeats, 2);
});

test('alerts when more than two beats are missed', () => {
  const result = evaluate(signed({ missedBeats: 3 }), options);
  assert.equal(result.decision, 'alert');
  assert.equal(result.exitCode, 1);
  assert.equal(result.reason, 'missed_heartbeat_threshold_exceeded');
});

test('rejects capacity overflow, negative or unsafe counters, and inconsistent decisions', () => {
  for (const overrides of [
    { activeDots: 10001 }, { activeDots: -1 }, { activeDots: 1.5 },
    { missedBeats: -1 }, { missedBeats: Number.MAX_SAFE_INTEGER + 1 },
    { missedBeats: 3, decision: 'healthy' }, { missedBeats: 2, decision: 'alert' },
    { closureHash: 'z'.repeat(64) }, { commitSha: 'bad' }, { timestamp: 'not-a-date' }
  ]) assert.throws(() => signed(overrides), /heartbeat_metadata_invalid/);
});

test('rejects tampering, invalid signatures, wrong keys, and unknown fields', () => {
  const tampered = signed();
  tampered.activeDots = 1;
  assert.equal(evaluate(tampered, options).exitCode, 2);

  const malformed = signed();
  malformed.signature = 'not-base64';
  assert.equal(evaluate(malformed, options).exitCode, 2);

  const wrong = crypto.generateKeyPairSync('ed25519');
  assert.equal(evaluate(signed(), { publicKey: wrong.publicKey }).exitCode, 2);

  const extra = { ...signed(), extra: true };
  assert.equal(evaluate(extra, options).exitCode, 2);
  assert.equal(evaluate(null, options).exitCode, 2);
});

test('rejects heartbeat identity mismatch and non-Ed25519 private keys', () => {
  const report = signed();
  report.heartbeatId = 'f'.repeat(64);
  assert.equal(evaluate(report, options).reason, 'heartbeat_hash_mismatch');
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => signReport(base, rsa.privateKey), /private_key_must_be_ed25519/);
});

test('CLI exits 0 healthy, 1 alert, and 2 invalid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heartbeat-monitor-'));
  try {
    const inputPath = path.join(dir, 'heartbeat.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const cli = path.resolve(__dirname, 'heartbeat.cjs');
    const run = report => {
      fs.writeFileSync(inputPath, JSON.stringify(report));
      return spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ missedBeats: 3 })).status, 1);
    fs.writeFileSync(inputPath, '{invalid');
    assert.equal(spawnSync(process.execPath, [cli, inputPath, keyPath], { encoding: 'utf8' }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
