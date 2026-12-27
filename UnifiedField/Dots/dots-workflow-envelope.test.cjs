'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { validateWorkflowInputs, buildWorkflowEvidence } = require('./dots-workflow-envelope.cjs');

function input(overrides = {}) {
  const sha = 'a'.repeat(40);
  return {
    TASK_ID: crypto.randomUUID(),
    TASK_DIGEST: 'b'.repeat(64),
    SOURCE_COMMIT: sha,
    IDEMPOTENCY_KEY: crypto.randomUUID(),
    CAPABILITIES: 'review,test',
    REF_NAME: 'hardbake/local-orchestrator-dots',
    GITHUB_SHA: sha,
    ...overrides
  };
}

test('workflow envelope accepts exact hardbake task and commit bindings', () => {
  const value = validateWorkflowInputs(input());
  assert.equal(value.ref, 'hardbake/local-orchestrator-dots');
  assert.deepEqual(value.capabilities, ['review', 'test']);
});

test('workflow envelope rejects main, source drift, and malformed identifiers', () => {
  assert.throws(() => validateWorkflowInputs(input({ REF_NAME: 'main' })), { code: 'workflow_ref_not_allowed' });
  assert.throws(() => validateWorkflowInputs(input({ SOURCE_COMMIT: 'c'.repeat(40) })), { code: 'workflow_source_commit_mismatch' });
  assert.throws(() => validateWorkflowInputs(input({ TASK_ID: 'not-a-uuid' })), { code: 'workflow_task_identity_invalid' });
  assert.throws(() => validateWorkflowInputs(input({ TASK_DIGEST: 'bad' })), { code: 'workflow_task_digest_invalid' });
});

test('workflow envelope rejects unapproved, duplicate, or excessive capabilities', () => {
  assert.throws(() => validateWorkflowInputs(input({ CAPABILITIES: 'review,deploy' })), { code: 'workflow_capabilities_not_allowed' });
  assert.throws(() => validateWorkflowInputs(input({ CAPABILITIES: 'review,review' })), { code: 'workflow_capabilities_not_allowed' });
  assert.throws(() => validateWorkflowInputs(input({ CAPABILITIES: 'review,test,review,test,review,test,review,test,review' })), { code: 'workflow_capabilities_not_allowed' });
});

test('evidence builder binds run ID, workflow, branch, and exact commit', () => {
  const value = validateWorkflowInputs(input());
  const evidence = buildWorkflowEvidence(value, { runId: 12345, workflowId: 'heavenzfire-dots.yml', ref: value.ref, headSha: value.sourceCommit });
  assert.equal(evidence.runId, 12345);
  assert.equal(evidence.headSha, value.sourceCommit);
  assert.equal(evidence.schema, 'heavenzfire.dots.github-evidence.v1');
  assert.throws(() => buildWorkflowEvidence(value, { runId: 12345, workflowId: 'other.yml', ref: value.ref, headSha: value.sourceCommit }), { code: 'workflow_evidence_context_mismatch' });
});
