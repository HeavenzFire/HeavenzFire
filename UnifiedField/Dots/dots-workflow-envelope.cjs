'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX64 = /^[a-f0-9]{64}$/i;
const HEX40 = /^[a-f0-9]{40}$/i;
const ALLOWED_REF = 'hardbake/local-orchestrator-dots';
const ALLOWED_CAPABILITIES = new Set(['review', 'test']);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function validateWorkflowInputs(input = {}) {
  const taskId = String(input.TASK_ID || input.taskId || '');
  const taskDigest = String(input.TASK_DIGEST || input.taskDigest || '');
  const sourceCommit = String(input.SOURCE_COMMIT || input.sourceCommit || '').toLowerCase();
  const idempotencyKey = String(input.IDEMPOTENCY_KEY || input.idempotencyKey || '');
  const ref = String(input.REF_NAME || input.ref || '');
  const headSha = String(input.headSha || input.GITHUB_SHA || '').toLowerCase();
  const rawCapabilities = input.CAPABILITIES ?? input.capabilities ?? '';
  const capabilities = Array.isArray(rawCapabilities)
    ? rawCapabilities.map(value => String(value).trim()).filter(Boolean)
    : String(rawCapabilities).split(',').map(value => value.trim()).filter(Boolean);
  if (!UUID.test(taskId) || !UUID.test(idempotencyKey)) fail('workflow_task_identity_invalid');
  if (!HEX64.test(taskDigest)) fail('workflow_task_digest_invalid');
  if (!HEX40.test(sourceCommit) || !HEX40.test(headSha) || sourceCommit !== headSha) fail('workflow_source_commit_mismatch');
  if (ref !== ALLOWED_REF) fail('workflow_ref_not_allowed');
  if (!capabilities.length || capabilities.length > 8 ||
      capabilities.some(value => !ALLOWED_CAPABILITIES.has(value)) ||
      new Set(capabilities).size !== capabilities.length) fail('workflow_capabilities_not_allowed');
  return Object.freeze({
    taskId: taskId.toLowerCase(),
    taskDigest: taskDigest.toLowerCase(),
    sourceCommit,
    idempotencyKey: idempotencyKey.toLowerCase(),
    ref,
    capabilities: capabilities.slice()
  });
}

function buildWorkflowEvidence(validated, context = {}) {
  const runId = Number(context.runId);
  const workflowId = String(context.workflowId || 'heavenzfire-dots.yml');
  const ref = String(context.ref || validated.ref);
  const headSha = String(context.headSha || validated.sourceCommit).toLowerCase();
  if (!validated || !Number.isSafeInteger(runId) || runId < 1) fail('workflow_run_id_invalid');
  if (workflowId !== 'heavenzfire-dots.yml' || ref !== ALLOWED_REF || headSha !== validated.sourceCommit) fail('workflow_evidence_context_mismatch');
  return Object.freeze({
    schema: 'heavenzfire.dots.github-evidence.v1',
    taskId: validated.taskId,
    idempotencyKey: validated.idempotencyKey,
    inputDigest: validated.taskDigest,
    sourceCommit: validated.sourceCommit,
    workflowId,
    ref,
    runId,
    capabilities: validated.capabilities.slice(),
    headSha
  });
}

module.exports = { ALLOWED_REF, ALLOWED_CAPABILITIES, validateWorkflowInputs, buildWorkflowEvidence };
