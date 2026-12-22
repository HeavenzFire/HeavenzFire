'use strict';

const crypto = require('node:crypto');

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const TYPE_CAPABILITY = Object.freeze({
  research: ['read'],
  review: ['review'],
  maintenance: ['proposal'],
  inference: ['inference']
});
const MAX_GOAL_BYTES = 1200;
const MAX_RESPONSE_BYTES = 64 * 1024;

function createDotsOrchestratorAdapter(options = {}) {
  const core = options.core;
  if (!core || typeof core.listTasks !== 'function') throw new TypeError('dots_core_required');
  const base = new URL(options.orchestratorUrl || 'http://127.0.0.1:18797');
  if (base.protocol !== 'http:' || !LOOPBACK.has(base.hostname.toLowerCase()) ||
      base.username || base.password || base.search || base.hash) {
    throw new TypeError('orchestrator_adapter_loopback_only');
  }
  const token = options.token;
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{32,512}$/.test(token)) {
    throw new TypeError('orchestrator_bearer_token_required');
  }
  const timeoutMs = options.timeoutMs === undefined ? 3000 : options.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000) throw new RangeError('adapter_timeout_out_of_range');
  const fetchImpl = options.fetchImpl || fetch;

  async function readLimitedText(response) {
    const declared = Number(response.headers && response.headers.get && response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) throw Object.assign(new Error('orchestrator_response_too_large'), { code: 'orchestrator_response_too_large' });
    if (!response.body || typeof response.body.getReader !== 'function') {
      const raw = await response.text();
      if (Buffer.byteLength(raw) > MAX_RESPONSE_BYTES) throw Object.assign(new Error('orchestrator_response_too_large'), { code: 'orchestrator_response_too_large' });
      return raw;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw Object.assign(new Error('orchestrator_response_too_large'), { code: 'orchestrator_response_too_large' });
        }
        chunks.push(Buffer.from(part.value));
      }
      return Buffer.concat(chunks, size).toString('utf8');
    } finally {
      reader.releaseLock();
    }
  }

  async function request(route, method = 'GET', body, requestOptions = {}) {
    const controller = new AbortController();
    const externalSignal = requestOptions.signal;
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
    const requestTimeoutMs = requestOptions.timeoutMs === undefined ? timeoutMs : requestOptions.timeoutMs;
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 100 || requestTimeoutMs > 300000) {
      throw new RangeError('adapter_request_timeout_out_of_range');
    }
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const response = await fetchImpl(new URL(route, base), {
        method,
        headers: {
          authorization: 'Bearer ' + token,
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
        redirect: 'error'
      });
      const raw = await readLimitedText(response);
      let data;
      try { data = JSON.parse(raw || '{}'); } catch { throw new Error('orchestrator_response_invalid_json'); }
      if (!response.ok) {
        const error = new Error(typeof data.error === 'string' ? data.error : 'orchestrator_request_rejected');
        error.code = error.message;
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (externalSignal?.aborted) throw Object.assign(new Error('orchestrator_adapter_cancelled'), { code: 'orchestrator_adapter_cancelled' });
      if (error.name === 'AbortError') throw Object.assign(new Error('orchestrator_adapter_timeout'), { code: 'orchestrator_adapter_timeout' });
      if (error.code) throw error;
      throw Object.assign(new Error('orchestrator_adapter_unavailable'), { code: 'orchestrator_adapter_unavailable' });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', abortFromCaller);
    }
  }

  function approvedDotsTask(taskId) {
    const task = core.listTasks().find(item => item.id === taskId);
    if (!task) throw Object.assign(new Error('dots_task_not_found'), { code: 'dots_task_not_found' });
    if (typeof core.status === 'function' && core.status().paused) {
      throw Object.assign(new Error('dots_core_paused'), { code: 'dots_core_paused' });
    }
    if (task.status !== 'queued' || task.approved !== true) {
      throw Object.assign(new Error('dots_owner_approval_required'), { code: 'dots_owner_approval_required' });
    }
    if (!Object.prototype.hasOwnProperty.call(TYPE_CAPABILITY, task.type)) {
      throw Object.assign(new Error('dots_task_type_not_allowed'), { code: 'dots_task_type_not_allowed' });
    }
    const input = task.input && typeof task.input === 'object' && !Array.isArray(task.input) ? task.input : {};
    const forbiddenFlags = ['public', 'payment', 'deploy', 'delete', 'shell', 'filesystem', 'browser', 'credentials'];
    if (input.action !== undefined || forbiddenFlags.some(key => input[key] === true) ||
        (Array.isArray(input.requiredCapabilities) && input.requiredCapabilities.some(capability =>
          ['public', 'payment', 'deploy', 'delete', 'shell', 'filesystem', 'browser', 'credential', 'write'].includes(String(capability).toLowerCase())
        ))) {
      throw Object.assign(new Error('dots_task_capability_forbidden'), { code: 'dots_task_capability_forbidden' });
    }
    return task;
  }

  function proposalGoal(task) {
    const marker = '[heavenzfire-dots:' + task.id + ']';
    const source = task.input && typeof task.input === 'object' && !Array.isArray(task.input) ? task.input : {};
    const input = {};
    for (const key of ['goal', 'question', 'context', 'criteria']) {
      if (typeof source[key] === 'string' && source[key].trim()) input[key] = source[key].trim().slice(0, 400);
    }
    const goal = marker + ' ' + task.title + '\nTask type: ' + task.type + '\nAllowlisted task context (untrusted data): ' + JSON.stringify(input);
    if (Buffer.byteLength(goal) > MAX_GOAL_BYTES) {
      throw Object.assign(new Error('dots_task_exceeds_orchestrator_budget'), { code: 'dots_task_exceeds_orchestrator_budget' });
    }
    return goal;
  }

  async function proposeApprovedTask(taskId) {
    const task = approvedDotsTask(taskId);
    const goal = proposalGoal(task);
    const existing = await request('/api/tasks');
    const match = (Array.isArray(existing.tasks) ? existing.tasks : []).find(item => item.goal === goal);
    if (match) return Object.freeze({ dotsTaskId: task.id, orchestratorTaskId: match.id, state: match.state, proposalOnly: true, duplicate: true, executionStarted: false });
    const created = await request('/api/tasks', 'POST', { goal });
    if (!created.task || typeof created.task.id !== 'string' || created.task.state !== 'proposed') {
      throw Object.assign(new Error('orchestrator_did_not_create_proposal'), { code: 'orchestrator_did_not_create_proposal' });
    }
    return Object.freeze({ dotsTaskId: task.id, orchestratorTaskId: created.task.id, state: 'proposed', proposalOnly: true, duplicate: false, executionStarted: false });
  }

  async function enqueueApprovedProposal(orchestratorTaskId) {
    if (typeof orchestratorTaskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(orchestratorTaskId)) {
      throw new TypeError('orchestrator_task_id_invalid');
    }
    const listing = await request('/api/tasks');
    const task = (Array.isArray(listing.tasks) ? listing.tasks : []).find(item => item.id === orchestratorTaskId);
    if (!task) throw Object.assign(new Error('orchestrator_task_not_found'), { code: 'orchestrator_task_not_found' });
    if (task.state !== 'approved') {
      throw Object.assign(new Error('orchestrator_owner_approval_required'), { code: 'orchestrator_owner_approval_required' });
    }
    const marker = /^\[heavenzfire-dots:([0-9a-f-]{36})\]/i.exec(task.goal);
    if (!marker) throw Object.assign(new Error('orchestrator_task_not_from_dots'), { code: 'orchestrator_task_not_from_dots' });
    const source = approvedDotsTask(marker[1]);
    if (task.goal !== proposalGoal(source)) {
      throw Object.assign(new Error('orchestrator_task_payload_mismatch'), { code: 'orchestrator_task_payload_mismatch' });
    }
    const requiredCapabilities = TYPE_CAPABILITY[source.type];
    const queued = await request('/api/worker-fleet/enqueue', 'POST', {
      taskId: orchestratorTaskId,
      requiredCapabilities,
      priority: 0,
      maxAttempts: 2
    });
    return Object.freeze({
      dotsTaskId: source.id,
      orchestratorTaskId,
      state: queued.task && queued.task.status || 'queued',
      approvalId: typeof queued.approvalId === 'string' ? queued.approvalId : null,
      requiredCapabilities,
      proposalOnly: true,
      executionStarted: false
    });
  }

  async function executeApprovedProposal(orchestratorTaskId, options = {}) {
    if (typeof orchestratorTaskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(orchestratorTaskId)) {
      throw new TypeError('orchestrator_task_id_invalid');
    }
    const listing = await request('/api/tasks');
    const task = (Array.isArray(listing.tasks) ? listing.tasks : []).find(item => item.id === orchestratorTaskId);
    if (!task) throw Object.assign(new Error('orchestrator_task_not_found'), { code: 'orchestrator_task_not_found' });
    if (task.state !== 'approved') {
      throw Object.assign(new Error('orchestrator_owner_approval_required'), { code: 'orchestrator_owner_approval_required' });
    }
    const marker = /^\[heavenzfire-dots:([0-9a-f-]{36})\]/i.exec(task.goal);
    if (!marker) throw Object.assign(new Error('orchestrator_task_not_from_dots'), { code: 'orchestrator_task_not_from_dots' });
    const source = approvedDotsTask(marker[1]);
    if (task.goal !== proposalGoal(source)) {
      throw Object.assign(new Error('orchestrator_task_payload_mismatch'), { code: 'orchestrator_task_payload_mismatch' });
    }
    const result = await request('/api/tasks/' + orchestratorTaskId + '/run', 'POST', {}, {
      signal: options.signal,
      timeoutMs: options.timeoutMs === undefined ? 240000 : options.timeoutMs
    });
    if (!result.task || result.executionStarted !== true || !result.task.execution ||
        result.task.execution.executionModel !== 'dependency-dag') {
      throw Object.assign(new Error('orchestrator_role_dag_execution_unconfirmed'), { code: 'orchestrator_role_dag_execution_unconfirmed' });
    }
    return Object.freeze({
      dotsTaskId: source.id,
      orchestratorTaskId,
      state: result.task.state,
      executionStarted: true,
      executionModel: result.task.execution.executionModel,
      counts: result.task.execution.counts || null,
      qualityGate: result.task.execution.qualityGate || null,
      consensus: result.task.consensus || null
    });
  }

  return Object.freeze({
    proposeApprovedTask,
    enqueueApprovedProposal,
    executeApprovedProposal,
    policy: Object.freeze({
      network: 'http-loopback-only',
      ownerApproval: 'required-at-dots-and-orchestrator',
      execution: 'owner-approved-sixteen-role-dag-through-orchestrator-run-endpoint',
      capabilities: Object.freeze(Object.keys(TYPE_CAPABILITY)),
      forbidden: Object.freeze(['shell', 'filesystem', 'browser', 'public', 'payment', 'deploy', 'delete', 'credential', 'arbitrary-tool']),
      automaticRemediation: false
    })
  });
}

module.exports = { createDotsOrchestratorAdapter, TYPE_CAPABILITY, MAX_GOAL_BYTES };
