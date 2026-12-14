import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLoopbackControlPlane, assertOwnedOrigin, canWake, createWorkerIdentity, nextPollDelayMs, validateTaskEnvelope, DEFAULT_CONTROL_PLANE, TASK_SCHEMA } from '../policy.mjs';
const now = Date.parse('2026-12-14T20:00:00.000Z');
const makeTask = () => ({ schema: TASK_SCHEMA, schemaVersion: 1, taskId: 'task-1', idempotencyKey: 'idem-1', taskType: 'report.summarize', issuerWorkerId: 'issuer-1', targetWorkerId: 'worker-1', capabilityGrantId: 'grant-1', approvalRef: 'approval-1', issuedAt: new Date(now - 1000).toISOString(), expiresAt: new Date(now + 60000).toISOString(), payload: { reportRef: 'sha256:abc123' } });

test('only explicitly allowlisted owned origins connect', () => {
  assert.equal(assertOwnedOrigin('https://services.heavenzfire.example', ['https://services.heavenzfire.example']), 'https://services.heavenzfire.example');
  assert.throws(() => assertOwnedOrigin('https://third-party.example', ['https://services.heavenzfire.example']), /not_owned/);
  assert.throws(() => assertOwnedOrigin('https://services.heavenzfire.example', []), /allowlist_required/);
});
test('control plane must remain on loopback port 8765', () => {
  assert.equal(assertLoopbackControlPlane(DEFAULT_CONTROL_PLANE), DEFAULT_CONTROL_PLANE);
  for (const url of ['https://127.0.0.1:8765','http://0.0.0.0:8765','http://192.168.1.4:8765','http://127.0.0.1:9000','http://127.0.0.1','http://127.0.0.1:8765/admin','http://user:pass@127.0.0.1:8765']) assert.throws(() => assertLoopbackControlPlane(url));
});
test('task requires target, valid time, approved grant and typed payload', () => {
  assert.equal(validateTaskEnvelope(makeTask(), { workerId: 'worker-1', now, approvedGrantIds: ['grant-1'] }).taskId, 'task-1');
  const wrong = makeTask(); wrong.targetWorkerId = 'other';
  assert.throws(() => validateTaskEnvelope(wrong, { workerId: 'worker-1', now, approvedGrantIds: ['grant-1'] }), /wrong_target/);
  assert.throws(() => validateTaskEnvelope(makeTask(), { workerId: 'worker-1', now, approvedGrantIds: [] }), /grant_not_approved/);
  const expired = makeTask(); expired.expiresAt = new Date(now - 1).toISOString();
  assert.throws(() => validateTaskEnvelope(expired, { workerId: 'worker-1', now, approvedGrantIds: ['grant-1'] }), /not_current/);
});
test('rejects executable payload fields and oversized payloads', () => {
  const executable = makeTask(); executable.payload = { command: 'echo unsafe' };
  assert.throws(() => validateTaskEnvelope(executable, { workerId: 'worker-1', now, approvedGrantIds: ['grant-1'] }), /executable_payload/);
  assert.throws(() => validateTaskEnvelope(makeTask(), { workerId: 'worker-1', now, approvedGrantIds: ['grant-1'], maxPayloadBytes: 1 }), /too_large/);
});
test('identity is explicit and separate from task trust', () => {
  assert.deepEqual(createWorkerIdentity({ workerId: 'worker-1', publicKeyFingerprint: 'sha256:key', substrate: 'extension-mv3' }), { workerId: 'worker-1', publicKeyFingerprint: 'sha256:key', substrate: 'extension-mv3' });
  assert.throws(() => createWorkerIdentity({ workerId: 'worker-1', substrate: 'extension-mv3' }), /required/);
});
test('sleep/wake respects kill switch and grant revocation', () => {
  assert.equal(canWake({ hasEligibleTask: true }), true);
  assert.equal(canWake({ hasEligibleTask: false }), false);
  assert.equal(canWake({ hasEligibleTask: true, killSwitch: true }), false);
  assert.equal(canWake({ hasEligibleTask: true, grantValid: false }), false);
  assert.equal(canWake({ hasEligibleTask: false, leaseExpired: true }), true);
});
test('poll backoff is bounded and jitter configurable', () => {
  assert.equal(nextPollDelayMs(0, { baseMs: 1000, maxMs: 8000, jitter: 0, random: () => 0.5 }), 1000);
  assert.equal(nextPollDelayMs(8, { baseMs: 1000, maxMs: 8000, jitter: 0, random: () => 0.5 }), 8000);
  assert.throws(() => nextPollDelayMs(-1), /attempt/);
});
