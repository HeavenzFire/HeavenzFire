'use strict';

// Bounded, local-only action executor. It never invokes a shell, network, or arbitrary command.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { appendLedger, evaluateSession } = require('./spirit-angelus.cjs');
const { resolveTrustedApproval } = require('../FieldCore/trusted-approval.cjs');

const MAX_READ_BYTES = 256 * 1024;
const MAX_ARTIFACT_BYTES = 64 * 1024;
const MAX_PLAN_TASKS = 16;
const ARTIFACT_ROOT = path.join('artifacts', 'spirit-angelus');
const SECRET_SEGMENT = /(^|[._-])(env|secrets?|credentials?|tokens?|private[-_]?key|id_rsa)([._-]|$)/i;

function fail(code) { const e = new Error(code); e.code = code; throw e; }
function relativePath(value) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\\') || value.startsWith('/')) fail('path_invalid');
  const parts = value.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || SECRET_SEGMENT.test(p))) fail('path_denied');
  return parts.join(path.sep);
}
function assertNoSymlink(root, target, allowMissingLeaf = false) {
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) fail('path_outside_workspace');
  let cursor = root;
  const parts = rel.split(path.sep);
  for (let i = 0; i < parts.length; i++) {
    cursor = path.join(cursor, parts[i]);
    let st;
    try { st = fs.lstatSync(cursor); }
    catch (e) {
      if (e.code === 'ENOENT' && allowMissingLeaf) continue;
      throw e;
    }
    if (st.isSymbolicLink()) fail('symlink_path_denied');
    if (i < parts.length - 1 && !st.isDirectory()) fail('path_component_not_directory');
  }
}
function ensureDirectories(root, directory) {
  const rel = path.relative(root, directory);
  if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) fail('path_outside_workspace');
  let cursor = root;
  for (const part of rel.split(path.sep)) {
    cursor = path.join(cursor, part);
    try {
      const st = fs.lstatSync(cursor);
      if (st.isSymbolicLink()) fail('symlink_path_denied');
      if (!st.isDirectory()) fail('path_component_not_directory');
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      fs.mkdirSync(cursor, { mode: 0o700 });
    }
  }
}
function digest(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function executePlanCore({ workspace, plan, capabilities, sessionPolicy, ledgerPath, approval, timestamp = () => new Date().toISOString() }) {
  if (typeof workspace !== 'string' || !Array.isArray(plan) || !Array.isArray(capabilities) ||
      typeof ledgerPath !== 'string' || !ledgerPath.trim()) fail('executor_input_invalid');
  // A caller must supply an explicit, current Spirit Angelus policy evaluation input.
  // This local policy gate is not a cryptographic human-identity or approval proof.
  let policyReport;
  try { policyReport = evaluateSession(sessionPolicy); } catch { fail('session_policy_invalid'); }
  if (policyReport.decision !== 'ALLOW') fail('session_policy_denied:' + policyReport.decision);
  if (plan.length > MAX_PLAN_TASKS) fail('plan_task_limit_exceeded');
  const budget = sessionPolicy.budget || {};
  if (budget.maxRequests !== undefined && budget.requestsUsed + plan.length > budget.maxRequests) {
    fail('session_policy_denied:PAUSE');
  }
  const taskIds = new Set();
  for (const task of plan) {
    if (!task || typeof task !== 'object' || Array.isArray(task) ||
        typeof task.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(task.id) || taskIds.has(task.id)) {
      fail('task_invalid_or_duplicate');
    }
    taskIds.add(task.id);
  }
  const allowedCapabilities = new Set(['workspace.read', 'artifact.create']);
  if (capabilities.some(capability => !allowedCapabilities.has(capability))) fail('capability_not_allowlisted');
  const root = fs.realpathSync(workspace);
  if (!fs.statSync(root).isDirectory()) fail('workspace_not_directory');
  const ledgerRel = relativePath(ledgerPath);
  if (!ledgerRel.startsWith(ARTIFACT_ROOT + path.sep)) fail('ledger_path_outside_dedicated_directory');
  const ledgerTarget = path.resolve(root, ledgerRel);
  ensureDirectories(root, path.dirname(ledgerTarget));
  assertNoSymlink(root, ledgerTarget, true);
  const grants = new Set(capabilities);
  const results = [];

  for (const task of plan) {
    let result;
    try {
      if (task.type === 'read_file') {
        if (!grants.has('workspace.read')) fail('capability_missing:workspace.read');
        const rel = relativePath(task.path);
        const target = path.resolve(root, rel);
        assertNoSymlink(root, target);
        const st = fs.statSync(target);
        if (!st.isFile() || st.size > MAX_READ_BYTES) fail('read_file_type_or_size_denied');
        const content = fs.readFileSync(target, 'utf8');
        result = { id: task.id, type: task.type, status: 'completed', path: rel.split(path.sep).join('/'), bytes: Buffer.byteLength(content), content };
      } else if (task.type === 'create_artifact') {
        if (!grants.has('artifact.create')) fail('capability_missing:artifact.create');
        if (typeof task.content !== 'string') fail('artifact_content_must_be_string');
        const bytes = Buffer.byteLength(task.content);
        if (bytes > MAX_ARTIFACT_BYTES) fail('artifact_size_limit_exceeded');
        const rel = relativePath(task.path);
        if (!rel.startsWith(ARTIFACT_ROOT + path.sep)) fail('artifact_path_outside_dedicated_directory');
        const target = path.resolve(root, rel);
        const parent = path.dirname(target);
        ensureDirectories(root, parent);
        assertNoSymlink(root, target, true);
        const fd = fs.openSync(target, 'wx', 0o600);
        try { fs.writeFileSync(fd, task.content, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        result = { id: task.id, type: task.type, status: 'completed', path: rel.split(path.sep).join('/'), bytes, sha256: digest(task.content) };
      } else fail('task_type_not_allowlisted');
    } catch (error) {
      result = { id: task.id, type: String(task.type || 'unknown'), status: 'abstained', reason: String(error.code || error.message || 'action_failed').slice(0, 120) };
    }

    const evidence = {
      protocol: 'Spirit Angelus bounded executor',
      task: { id: result.id, type: result.type, status: result.status, path: result.path || null,
        bytes: result.bytes || 0, sha256: result.sha256 || null, reason: result.reason || null },
      authority: { capabilities: [...grants].sort(), noShell: true, noNetwork: true },
      trustedApproval: { approvalId: approval.approvalId, approvedBy: approval.approvedBy, method: approval.method,
        verifiedAt: approval.verifiedAt, evidenceSha256: approval.evidenceSha256, subjectSha256: approval.subjectSha256 },
    };
    appendLedger(ledgerTarget, evidence, timestamp());
    results.push(result);
  }
  return { schemaVersion: 1, mode: 'bounded-local-execution', results };
}


function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}
function approvedPlanHash({ plan, capabilities, sessionPolicy, workspace, ledgerPath }) {
  return digest(JSON.stringify(canonicalize({ plan, capabilities: [...capabilities].sort(), sessionPolicy, workspace, ledgerPath })));
}
function buildApprovalGoal(args) {
  return 'SPIRIT_ANGELUS_EXECUTION_V1:' + approvedPlanHash(args);
}

// This is the only exported execution entry point. The configured trusted verifier
// must validate a fresh, task-bound approval over the complete execution request.
async function executeApprovedPlan({ approvalVerifier, taskId, taskGoal, approvalEvidence, workspace, plan, capabilities,
  sessionPolicy, ledgerPath, timestamp = () => new Date().toISOString() }) {
  if (typeof approvalVerifier !== 'function') fail('trusted_approval_verifier_not_configured');
  if (typeof taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(taskId)) fail('approval_task_id_invalid');
  const expectedGoal = buildApprovalGoal({ plan, capabilities, sessionPolicy, workspace, ledgerPath });
  if (taskGoal !== expectedGoal) fail('approval_goal_does_not_match_execution_plan');
  const goalHash = digest(taskGoal);
  const approval = await resolveTrustedApproval({
    verifier: approvalVerifier,
    action: 'execute_task',
    subject: { taskId, goalHash },
    evidence: approvalEvidence
  });
  const result = executePlanCore({ workspace, plan, capabilities, sessionPolicy, ledgerPath, approval, timestamp });
  return { ...result, approval: { approvalId: approval.approvalId, approvedBy: approval.approvedBy,
    method: approval.method, verifiedAt: approval.verifiedAt, subjectSha256: approval.subjectSha256 } };
}

module.exports = { executeApprovedPlan, approvedPlanHash, buildApprovalGoal, MAX_READ_BYTES, MAX_ARTIFACT_BYTES, MAX_PLAN_TASKS, ARTIFACT_ROOT };
