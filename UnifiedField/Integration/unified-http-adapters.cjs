'use strict';

const { execFileSync } = require('node:child_process');

function loopbackOrigin(value, label) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) throw new Error(label + '_must_be_loopback_http');
  return url.origin;
}

function createHttpAdapters({
  dotsToken = process.env.HF_DOTS_TOKEN,
  orchestratorToken = process.env.HF_ORCHESTRATOR_BEARER_TOKEN,
  dotsUrl = process.env.HF_DOTS_URL || 'http://127.0.0.1:18799',
  orchestratorUrl = process.env.HF_ORCHESTRATOR_URL || 'http://127.0.0.1:18797',
  fetchImpl = fetch,
  githubGetCommit
} = {}) {
  if (typeof dotsToken !== 'string' || dotsToken.length < 32) throw new Error('dots_api_token_unavailable');
  if (typeof orchestratorToken !== 'string' || orchestratorToken.length < 32) throw new Error('orchestrator_api_token_unavailable');
  const dBase = loopbackOrigin(dotsUrl, 'dots_url');
  const oBase = loopbackOrigin(orchestratorUrl, 'orchestrator_url');

  async function request(base, token, route, method = 'GET', body) {
    const response = await fetchImpl(new URL(route, base), {
      method, redirect: 'error',
      headers: { authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload && payload.error) || ('http_' + response.status));
    return payload;
  }

  const dots = {
    async listTasks() { return (await request(dBase, dotsToken, '/v1/tasks')).tasks; },
    async claimNext(workerId, types) { return (await request(dBase, dotsToken, '/v1/leases/claim', 'POST', { workerId, types })).task; },
    async heartbeatTask(taskId, workerId, leaseGeneration, leaseMs = 60000) {
      return (await request(dBase, dotsToken, '/v1/leases/heartbeat', 'POST', { taskId, workerId, leaseGeneration, leaseMs })).task;
    },
    async releaseTask(taskId, workerId, leaseGeneration, reason, delayMs) {
      return (await request(dBase, dotsToken, '/v1/leases/release', 'POST', { taskId, workerId, leaseGeneration, reason, delayMs })).task;
    },
    async completeTask(taskId, workerId, leaseGeneration, result) {
      return (await request(dBase, dotsToken, '/v1/tasks/' + encodeURIComponent(taskId) + '/complete', 'POST', { workerId, leaseGeneration, result })).task;
    },
    async failTask(taskId, workerId, leaseGeneration, error, options = {}) {
      return (await request(dBase, dotsToken, '/v1/tasks/' + encodeURIComponent(taskId) + '/fail', 'POST', {
        workerId, leaseGeneration, error, retryable: options.retryable === true
      })).task;
    }
  };

  const orchestrator = {
    async getTask(taskId) {
      const result = await request(oBase, orchestratorToken, '/api/tasks');
      const task = (result.tasks || []).find(item => item.id === taskId);
      if (!task) throw new Error('orchestrator_task_not_found');
      return task;
    },
    async runApproved(taskId) {
      return request(oBase, orchestratorToken, '/api/tasks/' + encodeURIComponent(taskId) + '/run', 'POST', {});
    }
  };

  const github = {
    async getCommit(sha) {
      if (!/^[a-f0-9]{40}$/i.test(String(sha))) return null;
      if (typeof githubGetCommit === 'function') return githubGetCommit(String(sha).toLowerCase());
      const output = execFileSync('D:\\HeavenzFire\\Tools\\gh\\bin\\gh.exe', [
        'api', 'repos/HeavenzFire/HeavenzFire/commits/' + String(sha).toLowerCase()
      ], { encoding: 'utf8', timeout: 5000, maxBuffer: 128 * 1024, windowsHide: true });
      const data = JSON.parse(output);
      return { repository: 'HeavenzFire/HeavenzFire', sha: String(data.sha || '').toLowerCase(), exists: true };
    }
  };

  const executeLocal = async ({ orchestratorTask }) => orchestrator.runApproved(orchestratorTask.id);
  return Object.freeze({ dots, orchestrator, github, executeLocal });
}

module.exports = { loopbackOrigin, createHttpAdapters };
