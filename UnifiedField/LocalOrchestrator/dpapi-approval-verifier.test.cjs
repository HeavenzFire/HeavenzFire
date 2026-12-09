'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createDpapiApprovalVerifier, signApprovalEvidence } = require('./dpapi-approval-verifier.cjs');

const key = crypto.randomBytes(32).toString('base64');
const taskId = '11111111-2222-4333-8444-555555555555';
const goalHash = 'a'.repeat(64);
const now = Date.parse('2026-11-12T17:00:00.000Z');

function evidence(overrides = {}) {
  return signApprovalEvidence(key, {
    action: 'execute_task',
    taskId,
    goalHash,
    approvalId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    approvedBy: 'ZDH\\rucke',
    reason: 'Reviewed the exact task goal.',
    issuedAt: new Date(now).toISOString(),
    ...overrides
  });
}

test('accepts a valid task-bound, time-limited approval signature', async () => {
  const verify = createDpapiApprovalVerifier(key, { now: () => now });
  const result = await verify({ action: 'execute_task', subject: { taskId, goalHash }, evidence: evidence() });
  assert.equal(result.approved, true);
  assert.equal(result.approvedBy, 'ZDH\\rucke');
  assert.equal(result.method, 'dpapi-hmac-sha256-interactive');
});

test('rejects changed goal, task, action, or signature', async () => {
  const verify = createDpapiApprovalVerifier(key, { now: () => now });
  await assert.rejects(verify({ action: 'execute_task', subject: { taskId, goalHash: 'b'.repeat(64) }, evidence: evidence() }), /context_mismatch/);
  await assert.rejects(verify({ action: 'other_action', subject: { taskId, goalHash }, evidence: evidence() }), /context_mismatch/);
  const changed = evidence();
  changed.reason = 'Changed after signing';
  await assert.rejects(verify({ action: 'execute_task', subject: { taskId, goalHash }, evidence: changed }), /signature_invalid/);
});

test('rejects a valid signed evidence record bound to a different task UUID', async () => {
  const verify = createDpapiApprovalVerifier(key, { now: () => now });
  const otherTaskId = '99999999-2222-4333-8444-555555555555';
  await assert.rejects(
    verify({ action: 'execute_task', subject: { taskId: otherTaskId, goalHash }, evidence: evidence() }),
    /context_mismatch/
  );
});

test('rejects expired, future-dated, and malformed signatures', async () => {
  const verify = createDpapiApprovalVerifier(key, { now: () => now });
  await assert.rejects(verify({ action: 'execute_task', subject: { taskId, goalHash }, evidence: evidence({ issuedAt: new Date(now - 6 * 60 * 1000).toISOString() }) }), /expired/);
  await assert.rejects(verify({ action: 'execute_task', subject: { taskId, goalHash }, evidence: evidence({ issuedAt: new Date(now + 2 * 60 * 1000).toISOString() }) }), /expired/);
  const malformed = evidence();
  malformed.signature = 'not-a-signature';
  await assert.rejects(verify({ action: 'execute_task', subject: { taskId, goalHash }, evidence: malformed }), /signature_invalid/);
});

test('rejects missing or incorrectly sized DPAPI-derived key', () => {
  assert.throws(() => createDpapiApprovalVerifier(''), /not_configured/);
  assert.throws(() => createDpapiApprovalVerifier(Buffer.from('short').toString('base64')), /32_bytes/);
});

const interopFixture = process.env.HF_APPROVAL_INTEROP_FIXTURE;
if (interopFixture) {
  test('PowerShell HMAC signer interoperates with the Node approval verifier', async () => {
    const fixture = JSON.parse(require('node:fs').readFileSync(interopFixture, 'utf8'));
    const verify = createDpapiApprovalVerifier(process.env.HF_APPROVAL_HMAC_KEY || fixture.key, { now: () => Date.parse(fixture.evidence.issuedAt) });
    const result = await verify({
      action: fixture.evidence.action,
      subject: { taskId: fixture.evidence.taskId, goalHash: fixture.evidence.goalHash },
      evidence: fixture.evidence
    });
    assert.equal(result.approved, true);
    assert.equal(result.method, 'dpapi-hmac-sha256-interactive');
  });
}
