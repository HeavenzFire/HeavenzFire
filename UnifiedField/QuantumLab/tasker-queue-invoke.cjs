'use strict';

const DEFAULT_BASE_URL = 'http://127.0.0.1:18811';
const DEFAULT_POLL_INTERVAL_MS = 250;
const DEFAULT_TIMEOUT_MS = 120000;

function validateLoopbackBaseUrl(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new TypeError('Tasker baseUrl must be a valid URL'); }
  const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
  if (url.protocol !== 'http:' || !loopback.has(url.hostname.toLowerCase()) ||
      url.username || url.password || url.search || url.hash) {
    throw new TypeError('Tasker queue must use HTTP loopback URL without credentials, query, or fragment');
  }
  return url;
}

function safeError(value) {
  return String(value && value.message || value || 'tasker_queue_request_failed')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function createTaskerQueueInvoker(options = {}) {
  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '');
  validateLoopbackBaseUrl(baseUrl);
  const token = options.token;
  if (typeof token !== 'string' || token.length < 32) {
    throw new TypeError('Tasker API token must contain at least 32 characters');
  }
  const fetchImpl = options.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch implementation is required');

  const pollIntervalMs = options.pollIntervalMs === undefined
    ? DEFAULT_POLL_INTERVAL_MS : Number(options.pollIntervalMs);
  const defaultTimeoutMs = options.timeoutMs === undefined
    ? DEFAULT_TIMEOUT_MS : Number(options.timeoutMs);
  if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 50 || pollIntervalMs > 5000) {
    throw new RangeError('pollIntervalMs must be 50..5000');
  }
  if (!Number.isInteger(defaultTimeoutMs) || defaultTimeoutMs < 1000 || defaultTimeoutMs > 120000) {
    throw new RangeError('timeoutMs must be 1000..120000');
  }

  const sleep = options.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = options.now || (() => Date.now());

  async function request(path, body, signal) {
    const response = await fetchImpl(baseUrl + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        ...(body === undefined ? {} : { 'content-type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error('Tasker HTTP ' + response.status + ': ' + safeError(data.error || 'request_failed'));
    }
    return data;
  }

  async function invoke({ prompt, roleId, timeoutMs = defaultTimeoutMs }) {
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
      throw new TypeError('role prompt must be 1..4000 characters');
    }
    if (typeof roleId !== 'string' || !/^[a-z][a-z0-9-]{1,63}$/.test(roleId)) {
      throw new TypeError('roleId is invalid');
    }
    const budget = Number(timeoutMs);
    if (!Number.isInteger(budget) || budget < 1000 || budget > 120000) {
      throw new RangeError('role timeoutMs must be 1000..120000');
    }

    const controller = new AbortController();
    const deadline = now() + budget;
    const timer = setTimeout(() => controller.abort(), budget);
    let taskId;
    try {
      const accepted = await request('/api/worker-tasks', {
        type: 'text',
        payload: { prompt, roleId },
        maxAttempts: 1
      }, controller.signal);
      taskId = accepted && accepted.task && accepted.task.id;
      if (typeof taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(taskId)) {
        throw new Error('Tasker enqueue response did not contain a valid task ID');
      }

      while (now() < deadline) {
        const listing = await request('/api/worker-tasks', undefined, controller.signal);
        const task = Array.isArray(listing.tasks)
          ? listing.tasks.find(item => item.id === taskId) : null;
        if (!task) throw new Error('Tasker task disappeared from durable queue');
        if (task.state === 'failed') {
          throw new Error('Tasker task failed: ' + safeError(task.lastError));
        }
        if (task.state === 'completed') {
          const result = task.result;
          if (!result || typeof result !== 'object' || result.modelOutputUnverified !== true) {
            throw new Error('Tasker result missing mandatory modelOutputUnverified marker');
          }
          const responseText = [result.response, result.summary, result.analysis]
            .find(value => typeof value === 'string' && value.trim());
          if (!responseText) throw new Error('Tasker result contains no textual model output');
          return {
            response: responseText.trim(),
            finishReason: typeof result.finishReason === 'string' ? result.finishReason : 'stop',
            durationMs: Number.isFinite(result.durationMs) ? result.durationMs : null,
            model: typeof result.model === 'string' ? result.model : null,
            modelOutputUnverified: true,
            queueTaskId: taskId
          };
        }
        await sleep(Math.min(pollIntervalMs, Math.max(1, deadline - now())));
      }
      throw new Error('Tasker role task timed out: ' + taskId);
    } catch (error) {
      controller.abort();
      if (controller.signal.aborted && error && error.name === 'AbortError') {
        throw new Error('Tasker role task timed out' + (taskId ? ': ' + taskId : ''));
      }
      throw new Error(safeError(error));
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({ invoke });
}

module.exports = { DEFAULT_BASE_URL, validateLoopbackBaseUrl, createTaskerQueueInvoker };
