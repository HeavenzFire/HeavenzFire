'use strict';

const path = require('node:path');
const os = require('node:os');
const { createOrchestrator } = require('./orchestrator.cjs');

function required(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error('missing_required_environment:' + name);
  return value.trim();
}

async function call(base, route, method, body) {
  const response = await fetch(new URL(route, base), {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error'
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('orchestrator_http_' + response.status + ':' + (payload.error || 'request_failed'));
  return payload;
}

async function main() {
  const goal = required('HF_CLOUD_GOAL');
  if (goal.length > 4000) throw new Error('goal_exceeds_4000_characters');
  if (process.env.HF_CLOUD_APPROVED !== 'true') throw new Error('explicit_cloud_execution_approval_required');

  const peerLinkUrl = required('HF_PEERLINK_URL');
  const peerLinkToken = required('HF_PEERLINK_TOKEN');
  const model = process.env.HF_PEERLINK_MODEL || 'heavenzfire-fast';
  const ledgerPath = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'heavenzfire-cloud-tasks.jsonl');
  const app = createOrchestrator({
    host: '127.0.0.1',
    port: 0,
    provider: 'peerlink',
    peerLinkUrl,
    peerLinkToken,
    model,
    ledgerPath,
    timeoutMs: 180000
  });
  const server = app.server;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const proposal = await call(base, '/api/tasks', 'POST', { goal });
    const taskId = proposal.task && proposal.task.id;
    if (!taskId) throw new Error('cloud_task_proposal_missing_id');
    await call(base, '/api/tasks/' + taskId + '/approve', 'POST', { approve: true });
    const result = await call(base, '/api/tasks/' + taskId + '/run', 'POST', {});
    const task = result.task;
    const execution = task && task.execution;
    const summary = {
      task_id: taskId,
      state: task && task.state,
      verification: task && task.verificationStatus,
      consensus: task && task.consensus && task.consensus.label,
      provider: execution && execution.provider,
      model: execution && execution.model,
      completed_roles: execution && execution.completedRoles,
      failed_roles: execution && execution.failedRoles,
      max_parallel: execution && execution.maxParallel,
      result_count: Array.isArray(task && task.results) ? task.results.length : 0
    };
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    if (!task || task.state !== 'completed' || !execution || execution.completedRoles !== 16 || execution.failedRoles !== 0) {
      throw new Error('cloud_orchestration_incomplete');
    }
    if (!task.consensus || task.consensus.label !== 'ABSTAIN') throw new Error('unexpected_verification_state');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  process.stderr.write('CLOUD_ORCHESTRATOR_FAILED=' + String(error.message || error) + '\n');
  process.exitCode = 1;
});