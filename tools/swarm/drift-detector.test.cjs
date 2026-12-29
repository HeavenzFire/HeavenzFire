'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { calculatedDrift, signReport, evaluate } = require('../../src/core/drift-detector.js');

const pair = crypto.generateKeyPairSync('ed25519');
const base = {
  version: 1,
  reportId: 'drift-test-1',
  commitSha: 'a'.repeat(40),
  checkpointHash: 'b'.repeat(64),
  expectedActiveDots: 100,
  observedActiveDots: 100,
  driftScore: 0,
  quorumHealth: 0.9,
  timestamp: '2026-12-29T04:22:00.000Z'
};

function make(overrides = {}) {
  const data = { ...base, ...overrides };
  if (!Object.hasOwn(overrides, 'driftScore')) {
    data.driftScore = calculatedDrift(data.expectedActiveDots, data.observedActiveDots);
  }
  return signReport(data, pair.privateKey);
}

function run(report, publicKey = pair.publicKey) {
  return evaluate(report, { publicKey });
}

test('canonical signed report is healthy and has a deterministic digest', () => {
  const report = make();
  const result = run(report);
  assert.equal(result.status, 'healthy');
  assert.equal(result.exitCode, 0);
  assert.match(result.reportHash, /^[a-f0-9]{64}$/);
});

test('accepts drift at the inclusive 0.05 healthy boundary', () => {
  const report = make({ observedActiveDots: 105 });
  assert.equal(run(report).exitCode, 0);
});

test('classifies drift above 0.05 through 0.10 as drift', () => {
  const report = make({ observedActiveDots: 108 });
  assert.equal(run(report).status, 'drift');
  assert.equal(run(report).exitCode, 1);
});

test('rejects drift greater than 0.10 as drift exit 1', () => {
  const report = make({ observedActiveDots: 111 });
  assert.equal(run(report).reason, 'drift_exceeds_rejection_limit');
  assert.equal(run(report).exitCode, 1);
});

test('rejects quorum health below 0.67', () => {
  const report = make({ quorumHealth: 0.66 });
  assert.equal(run(report).reason, 'quorum_health_below_minimum');
  assert.equal(run(report).exitCode, 2);
});

test('rejects invalid Ed25519 signature', () => {
  const report = make();
  report.signature = Buffer.alloc(64, 9).toString('base64');
  assert.equal(run(report).reason, 'signature_invalid');
  assert.equal(run(report).exitCode, 2);
});

test('rejects reports signed by a different key', () => {
  const other = crypto.generateKeyPairSync('ed25519');
  assert.equal(run(make(), other.publicKey).exitCode, 2);
});

test('rejects more than 10000 observed active dots', () => {
  const report = make({ expectedActiveDots: 10000, observedActiveDots: 10001 });
  assert.equal(run(report).reason, 'report_shape_invalid');
});

test('rejects drift score inconsistent with active-dot counts', () => {
  const report = make({ observedActiveDots: 108, driftScore: 0.01 });
  assert.equal(run(report).reason, 'drift_score_mismatch');
});

test('rejects malformed checkpoint hashes and timestamps', () => {
  assert.equal(run(make({ checkpointHash: 'bad' })).reason, 'report_shape_invalid');
  assert.equal(run(make({ timestamp: 'not-a-date' })).reason, 'report_shape_invalid');
});

test('zero expected dots has deterministic drift semantics', () => {
  assert.equal(calculatedDrift(0, 0), 0);
  assert.equal(calculatedDrift(0, 1), 1);
  assert.equal(run(make({ expectedActiveDots: 0, observedActiveDots: 0 })).exitCode, 0);
  assert.equal(run(make({ expectedActiveDots: 0, observedActiveDots: 1 })).exitCode, 1);
});

test('rejects malformed report and missing verification key', () => {
  assert.equal(evaluate(null).exitCode, 2);
  assert.equal(evaluate(make()).reason, 'signature_invalid');
});
