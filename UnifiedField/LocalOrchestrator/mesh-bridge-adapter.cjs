'use strict';

const crypto = require('node:crypto');

function assertLoopbackBaseUrl(value) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('mesh_bridge_url_invalid'); }
  if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname) || parsed.username || parsed.password) {
    throw new Error('mesh_bridge_must_use_http_loopback_without_credentials');
  }
  return parsed;
}

async function requestJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let body;
    try { body = await response.json(); } catch { throw new Error('mesh_bridge_invalid_json'); }
    if (!response.ok) throw new Error('mesh_bridge_http_' + response.status);
    return body;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('mesh_bridge_timeout');
    throw error;
  } finally { clearTimeout(timer); }
}

async function enqueueApprovedGoal({ baseUrl, token, taskId, goal, timeoutMs = 8000 }) {
  const base = assertLoopbackBaseUrl(baseUrl);
  if (typeof token !== 'string' || token.length < 32) throw new Error('mesh_bridge_token_required');
  if (typeof taskId !== 'string' || !taskId.trim() || taskId.length > 80) throw new Error('mesh_bridge_task_id_invalid');
  if (typeof goal !== 'string' || !goal.trim() || goal.length > 4000) throw new Error('mesh_bridge_goal_invalid');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error('mesh_bridge_timeout_invalid');

  // Only the digest crosses the bridge; the full approved goal remains in the orchestrator.
  const goalSha256 = crypto.createHash('sha256').update(goal, 'utf8').digest('hex');
  const clientTaskId = 'orchestrator-' + taskId;
  const enqueue = await requestJson(new URL('/api/mesh/enqueue', base), {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ type: 'hash_task', client_task_id: clientTaskId, payload: { input: goalSha256, rounds: 1 } })
  }, Math.min(timeoutMs, 5000));
  if (typeof enqueue.task_id !== 'string' || !enqueue.task_id.startsWith('hfmesh-')) throw new Error('mesh_bridge_task_id_missing');

  const deadline = Date.now() + timeoutMs;
  let task;
  while (Date.now() < deadline) {
    const result = await requestJson(new URL('/api/mesh/task?task_id=' + encodeURIComponent(enqueue.task_id), base), { method: 'GET' }, Math.min(timeoutMs, 3000));
    task = result.task;
    if (!task || task.task_id !== enqueue.task_id) throw new Error('mesh_bridge_task_response_invalid');
    if (task.status === 'completed' || task.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!task || task.status !== 'completed') throw new Error(task && task.status === 'failed' ? 'mesh_bridge_task_failed' : 'mesh_bridge_task_timeout');
  if (!task.result || task.result.algorithm !== 'iterated-sha256' || task.result.rounds !== 1 || !/^[a-f0-9]{64}$/.test(task.result.digest || '')) {
    throw new Error('mesh_bridge_receipt_invalid');
  }
  return {
    bridgeTaskId: task.task_id,
    clientTaskId,
    goalSha256,
    bridgeDigest: task.result.digest,
    algorithm: task.result.algorithm,
    rounds: task.result.rounds,
    status: task.status
  };
}

module.exports = { assertLoopbackBaseUrl, enqueueApprovedGoal };