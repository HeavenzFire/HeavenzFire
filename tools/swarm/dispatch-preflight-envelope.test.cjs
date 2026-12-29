'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createDispatchPreflightEnvelope, EXIT, COHORT, digest } = require('./dispatch-preflight-envelope.cjs');

const commitSha = '5e760907e79521d7f515c9d299a962aa797f334a';
const evidence = Object.fromEntries(Object.entries({
  readiness: 'PASS', attestation: 'PASS', actionPlan: 'READY',
  queue: 'VALID', cascade: 'COMPLETE', sweep: 'PASS'
}).map(([name, status], index) => [name, {
  status, commitSha, sha256: String(index + 1).repeat(64)
}]));
const request = { requestId: 'launch-preflight-001', commitSha, cohort: COHORT, evidence };

test('complete 10000-dot evidence bundle returns deterministic GO without dispatch', () => {
  const first = createDispatchPreflightEnvelope(request);
  const second = createDispatchPreflightEnvelope(request);
  assert.deepEqual(first, second);
  assert.equal(first.verdict, 'GO');
  assert.equal(first.exitCode, EXIT.GO);
  assert.deepEqual(first.cohort, { dots: 10000, waves: 10, shards: 100, dotsPerShard: 100 });
  assert.equal(first.evidence.length, 6);
  assert.equal(first.dispatchPerformed, false);
  assert.equal(first.dispatchAuthorized, false);
});

test('missing evidence yields HOLD and never implies dispatch', () => {
  const result = createDispatchPreflightEnvelope({ ...request, evidence: { readiness: evidence.readiness } });
  assert.equal(result.verdict, 'HOLD');
  assert.equal(result.exitCode, EXIT.HOLD);
  assert.equal(result.holds.includes('evidence_missing_attestation'), true);
  assert.equal(result.dispatchPerformed, false);
});

test('pending upstream state yields HOLD; explicit upstream failure yields FAIL', () => {
  const pending = createDispatchPreflightEnvelope({
    ...request, evidence: { ...evidence, cascade: { ...evidence.cascade, status: 'RUNNING' } }
  });
  assert.equal(pending.verdict, 'HOLD');
  const failed = createDispatchPreflightEnvelope({
    ...request, evidence: { ...evidence, readiness: { ...evidence.readiness, status: 'FAIL' } }
  });
  assert.equal(failed.verdict, 'FAIL');
  assert.equal(failed.exitCode, EXIT.FAIL);
});

test('malformed digest, commit mismatch, and wrong cohort fail closed', () => {
  const badDigest = createDispatchPreflightEnvelope({
    ...request, evidence: { ...evidence, queue: { ...evidence.queue, sha256: 'bad' } }
  });
  assert.equal(badDigest.verdict, 'FAIL');
  const mismatch = createDispatchPreflightEnvelope({
    ...request, evidence: { ...evidence, sweep: { ...evidence.sweep, commitSha: '0'.repeat(40) } }
  });
  assert.equal(mismatch.verdict, 'FAIL');
  assert.equal(createDispatchPreflightEnvelope({ ...request, cohort: { ...COHORT, dots: 9999 } }).verdict, 'FAIL');
});

test('integrity digest covers the complete canonical envelope payload', () => {
  const result = createDispatchPreflightEnvelope(request);
  const { integrity, ...payload } = result;
  assert.equal(integrity.algorithm, 'SHA-256');
  assert.equal(integrity.sha256, digest(payload));
});

test('CLI 10000-dot GO and HOLD paths preserve exit codes and plan-only behavior', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-preflight-'));
  try {
    const script = path.join(__dirname, 'dispatch-preflight-envelope.cjs');
    const input = path.join(dir, 'request.json');
    fs.writeFileSync(input, JSON.stringify(request));
    const go = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' });
    assert.equal(go.status, EXIT.GO);
    assert.equal(JSON.parse(go.stdout).verdict, 'GO');
    assert.equal(JSON.parse(go.stdout).dispatchPerformed, false);

    fs.writeFileSync(input, JSON.stringify({ ...request, evidence: {} }));
    const hold = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' });
    assert.equal(hold.status, EXIT.HOLD);
    assert.equal(JSON.parse(hold.stdout).verdict, 'HOLD');

    const usage = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(usage.status, EXIT.USAGE);
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, EXIT.GO);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed JSON uses the operational exit code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-preflight-invalid-'));
  try {
    const script = path.join(__dirname, 'dispatch-preflight-envelope.cjs');
    const input = path.join(dir, 'bad.json');
    fs.writeFileSync(input, '{');
    const result = spawnSync(process.execPath, [script, '--input', input], { encoding: 'utf8' });
    assert.equal(result.status, EXIT.OPERATIONAL);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
