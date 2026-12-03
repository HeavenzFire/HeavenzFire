'use strict';

function createWorkerAgent(options = {}) {
  const baseUrl = String(options.baseUrl || '').replace(/\/$/, '');
  const workerId = options.workerId;
  const token = options.token;
  const handlers = options.handlers instanceof Map ? options.handlers : new Map(Object.entries(options.handlers || {}));
  const fetchImpl = options.fetch || globalThis.fetch;
  if (!/^https?:\/\//i.test(baseUrl) || !workerId || typeof token !== 'string' || token.length < 32) throw new Error('worker_agent_configuration_invalid');
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== 'https:' && !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) throw new Error('remote_worker_transport_requires_https');
  if (typeof fetchImpl !== 'function') throw new Error('worker_agent_fetch_unavailable');
  for (const [type, handler] of handlers) if (!/^[a-z][a-z0-9.-]{1,63}$/.test(type) || typeof handler !== 'function') throw new TypeError('invalid_worker_agent_handler');

  async function request(path, body) {
    const response = await fetchImpl(baseUrl + path, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    let data;
    try { data = await response.json(); } catch { throw new Error('worker_coordinator_invalid_response'); }
    if (!response.ok) throw new Error(data.error || 'worker_coordinator_request_failed');
    return data;
  }
  async function runOnce(options = {}) {
    await request('/api/workers/' + workerId + '/heartbeat', { capabilities: [...handlers.keys()] });
    const claimed = await request('/api/workers/' + workerId + '/claim', { leaseMs: options.leaseMs });
    if (!claimed.assignment) return { state: 'idle' };
    const { lease, task } = claimed.assignment;
    const handler = handlers.get(task.type);
    if (!handler) {
      const receipt = await request('/api/workers/' + workerId + '/receipts', { leaseId: lease.id, status: 'failed', error: 'handler_not_registered_on_worker' });
      return { state: receipt.task.state, taskId: task.id, error: 'handler_not_registered_on_worker' };
    }
    try {
      const result = await handler(task.payload, { taskId: task.id, idempotencyKey: task.idempotencyKey, attempt: task.attempts });
      const receipt = await request('/api/workers/' + workerId + '/receipts', { leaseId: lease.id, status: 'succeeded', result: result === undefined ? {} : result });
      return { state: receipt.task.state, taskId: task.id, result: receipt.task.result };
    } catch (error) {
      const message = String(error && error.message || 'worker_handler_failed')
        .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
        .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
        .slice(0, 200);
      const receipt = await request('/api/workers/' + workerId + '/receipts', { leaseId: lease.id, status: 'failed', error: message });
      return { state: receipt.task.state, taskId: task.id, error: message };
    }
  }
  return Object.freeze({ runOnce });
}

module.exports = { createWorkerAgent };
