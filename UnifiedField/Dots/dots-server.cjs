'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const MAX_BODY_BYTES = 64 * 1024;

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}

function tokenMatches(expected, supplied) {
  if (typeof supplied !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createDotsServer(options = {}) {
  const core = options.core;
  const token = options.token;
  const host = options.host || '127.0.0.1';
  const port = Number(options.port ?? 18799);
  const githubEvidenceAdapter = options.githubEvidenceAdapter || null;
  if (!core) throw new Error('Dots Core instance is required');
  if (typeof token !== 'string' || token.length < 32) throw new Error('Dots API token must contain at least 32 characters');
  if (!LOOPBACK.has(host)) throw new Error('Dots API binds to loopback only');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('port must be 0..65535');

  async function readBody(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) fail(413, 'body_too_large', 'Request body exceeds 64 KiB');
      chunks.push(chunk);
    }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { fail(400, 'invalid_json', 'Request body must be valid JSON'); }
  }

  function send(response, status, payload) {
    const body = JSON.stringify(payload);
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    response.end(body);
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/health') {
      return send(response, 200, { ok: true, service: 'heavenzfire-dots', scope: 'process-liveness-only' });
    }
    const authorization = request.headers.authorization || '';
    const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
    if (!tokenMatches(token, supplied)) return send(response, 401, { ok: false, error: 'unauthorized' });

    try {
      if (request.method === 'GET' && url.pathname === '/v1/status') return send(response, 200, { ok: true, status: core.status() });
      if (request.method === 'GET' && url.pathname === '/v1/tasks') return send(response, 200, { ok: true, tasks: core.listTasks() });
      if (request.method === 'POST' && url.pathname === '/v1/github/dispatch') {
        if (!githubEvidenceAdapter) return send(response, 404, { ok: false, error: 'github_dispatch_adapter_not_configured' });
        const body = await readBody(request);
        const envelope = body.envelope;
        const task = core.listTasks().find(item => item.id === body.taskId);
        if (!task) return send(response, 404, { ok: false, error: 'task_not_found' });
        if (task.status !== 'queued' || task.approved !== true) return send(response, 409, { ok: false, error: 'dots_approval_required_before_dispatch' });
        if (!envelope || envelope.taskId !== task.id || envelope.inputDigest !== core.taskDigest(task.id) ||
            !task.input || envelope.sourceCommit !== task.input.sourceCommit) {
          return send(response, 409, { ok: false, error: 'dispatch_envelope_not_bound_to_approved_task' });
        }
        const result = await githubEvidenceAdapter.dispatch(envelope);
        const status = result.status === 'accepted' ? 202 : result.status === 'duplicate' ? 200 : 409;
        return send(response, status, { ok: status < 300, dispatch: result });
      }
      if (request.method === 'POST' && url.pathname === '/v1/github/reconcile') {
        if (!githubEvidenceAdapter) return send(response, 404, { ok: false, error: 'github_reconciliation_adapter_not_configured' });
        const body = await readBody(request);
        const envelope = body.envelope;
        const task = core.listTasks().find(item => item.id === body.taskId);
        if (!task) return send(response, 404, { ok: false, error: 'task_not_found' });
        if (task.status !== 'leased') return send(response, 409, { ok: false, error: 'current_dots_lease_required' });
        if (!envelope || envelope.taskId !== task.id || envelope.inputDigest !== core.taskDigest(task.id) ||
            !task.input || envelope.sourceCommit !== task.input.sourceCommit) {
          return send(response, 409, { ok: false, error: 'evidence_envelope_not_bound_to_leased_task' });
        }
        const result = await githubEvidenceAdapter.reconcile(envelope, body.evidence, task);
        if (result.status !== 'reconciled') return send(response, 409, { ok: false, reconciliation: result });
        const completed = core.completeTask(task.id, task.workerId, task.leaseGeneration, { githubEvidence: result.evidence });
        return send(response, 200, { ok: true, task: completed, reconciliation: result });
      }
      if (request.method === 'POST' && url.pathname === '/v1/control/run-state') {
        const control = core.setRunState(await readBody(request));
        return send(response, 200, { ok: true, control });
      }
      if (request.method === 'POST' && url.pathname === '/v1/tasks') {
        const task = core.createTask(await readBody(request));
        return send(response, 201, { ok: true, task });
      }
      if (request.method === 'POST' && url.pathname === '/v1/leases/claim') {
        const body = await readBody(request);
        return send(response, 200, { ok: true, task: core.claimNext(body.workerId, body.types) });
      }
      if (request.method === 'POST' && url.pathname === '/v1/leases/heartbeat') {
        const body = await readBody(request);
        return send(response, 200, { ok: true, task: core.heartbeatTask(body.taskId, body.workerId, body.leaseGeneration, body.leaseMs) });
      }
      if (request.method === 'POST' && url.pathname === '/v1/leases/release') {
        const body = await readBody(request);
        return send(response, 200, { ok: true, task: core.releaseTask(body.taskId, body.workerId, body.leaseGeneration, body.reason, body.delayMs) });
      }
      const approve = url.pathname.match(/^\/v1\/tasks\/([A-Za-z0-9-]+)\/approve$/);
      if (request.method === 'POST' && approve) {
        const task = core.approveTask(approve[1], await readBody(request));
        return send(response, 200, { ok: true, task });
      }
      const cancel = url.pathname.match(/^\/v1\/tasks\/([A-Za-z0-9-]+)\/cancel$/);
      if (request.method === 'POST' && cancel) {
        const task = core.cancelTask(cancel[1]);
        return send(response, 200, { ok: true, task });
      }
      const complete = url.pathname.match(/^\/v1\/tasks\/([A-Za-z0-9-]+)\/complete$/);
      if (request.method === 'POST' && complete) {
        const body = await readBody(request);
        const task = core.completeTask(complete[1], body.workerId, body.leaseGeneration, body.result);
        return send(response, 200, { ok: true, task });
      }
      const failed = url.pathname.match(/^\/v1\/tasks\/([A-Za-z0-9-]+)\/fail$/);
      if (request.method === 'POST' && failed) {
        const body = await readBody(request);
        const task = core.failTask(failed[1], body.workerId, body.leaseGeneration, body.error, { retryable: body.retryable === true, retryDelayMs: body.retryDelayMs });
        return send(response, 200, { ok: true, task });
      }
      return send(response, 404, { ok: false, error: 'not_found' });
    } catch (error) {
      return send(response, error.status || 400, { ok: false, error: error.code || 'request_rejected', message: String(error.message || 'Request rejected').slice(0, 300) });
    }
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) send(response, 500, { ok: false, error: 'internal_error' });
      else response.destroy();
    });
  });

  return Object.freeze({
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        resolve(server.address());
      });
    }),
    close: () => new Promise((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); }),
    address: () => server.address()
  });
}

module.exports = { createDotsServer };
