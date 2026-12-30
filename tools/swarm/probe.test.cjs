'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  VERSION, canonicalPayload, evaluate, signProbe
} = require('../../src/core/readiness-probe.js');

const keys = crypto.generateKeyPairSync('ed25519');
const NOW = '2026-12-29T10:50:00.000Z';
const base = {
  probeId: 'readiness-test-001',
  commitSha: 'a'.repeat(40),
  signoffHash: 'b'.repeat(64),
  activeDots: 10000,
  latencyMs: 2000,
  errorRate: 0.01,
  decision: 'ready',
  timestamp: NOW
};
const options = { publicKey: keys.publicKey };

function signed(overrides = {}) {
  return signProbe({ ...base, ...overrides }, keys.privateKey);
}

test('canonical payload is versioned, sorted, and excludes signature', () => {
  const probe = signed();
  const first = canonicalPayload(probe).toString('utf8');
  probe.signature = 'different';
  assert.equal(canonicalPayload(probe).toString('utf8'), first);
  assert.match(first, /^\{"version":"ReadinessProbe v1"/);
  assert.equal(VERSION, 'ReadinessProbe v1');
});

test('ready at every inclusive readiness boundary', () => {
  const outcome = evaluate(signed(), options);
  assert.equal(outcome.decision, 'ready');
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.activeDots, 10000);
  assert.equal(outcome.latencyMs, 2000);
  assert.equal(outcome.errorRate, 0.01);
  assert.match(outcome.probeHash, /^[a-f0-9]{64}$/);
});

test('holds above active dot capacity', () => {
  const outcome = evaluate(signed({ activeDots: 10001 }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('holds for error rate above ready threshold but within rejection ceiling', () => {
  const outcome = evaluate(signed({ errorRate: 0.02 }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('holds when signed probe explicitly requests hold', () => {
  const outcome = evaluate(signed({ decision: 'hold' }), options);
  assert.equal(outcome.decision, 'hold');
  assert.equal(outcome.exitCode, 1);
});

test('rejects latency above 2000ms', () => {
  const outcome = evaluate(signed({ latencyMs: 2000.01 }), options);
  assert.equal(outcome.decision, 'invalid');
  assert.equal(outcome.exitCode, 2);
  assert.equal(outcome.reason, 'latency_limit_exceeded');
});

test('rejects error rate above 0.05', () => {
  const outcome = evaluate(signed({ errorRate: 0.050001 }), options);
  assert.equal(outcome.decision, 'invalid');
  assert.equal(outcome.exitCode, 2);
  assert.equal(outcome.reason, 'error_rate_rejected');
});

test('rejects invalid signatures and signed-payload tampering', () => {
  const invalidSignature = signed();
  invalidSignature.signature = Buffer.alloc(64).toString('base64');
  assert.equal(evaluate(invalidSignature, options).exitCode, 2);

  const tampered = signed();
  tampered.signoffHash = 'c'.repeat(64);
  assert.equal(evaluate(tampered, options).exitCode, 2);
});

test('rejects malformed schema, unsafe counts, and unknown fields', () => {
  const negativeDots = signed(); negativeDots.activeDots = -1;
  const infiniteLatency = signed(); infiniteLatency.latencyMs = Infinity;
  assert.equal(evaluate(negativeDots, options).exitCode, 2);
  assert.equal(evaluate(infiniteLatency, options).exitCode, 2);
  assert.equal(evaluate({ ...signed(), extra: true }, options).exitCode, 2);
  assert.equal(evaluate(null, options).exitCode, 2);
});

test('CLI returns 0 for ready, 1 for hold, and 2 for invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readiness-probe-'));
  try {
    const inputPath = path.join(dir, 'probe.json');
    const keyPath = path.join(dir, 'public.pem');
    fs.writeFileSync(keyPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const run = probe => {
      fs.writeFileSync(inputPath, JSON.stringify(probe));
      return spawnSync(process.execPath, [
        path.join(__dirname, 'probe.cjs'), inputPath, keyPath
      ], { encoding: 'utf8' });
    };
    assert.equal(run(signed()).status, 0);
    assert.equal(run(signed({ activeDots: 10001 })).status, 1);
    assert.equal(run({ malformed: true }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
