'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { createTasker } = require('./tasker.cjs');
const { createGitHubPrMonitorHandler } = require('./github-pr-monitor.cjs');
const { createWorkerCoordinator } = require('./worker-coordinator.cjs');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 18810;

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function createTaskerServer(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const port = options.port === undefined ? DEFAULT_PORT : options.port;
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('tasker_must_bind_loopback');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('tasker_port_invalid');
  const apiToken = options.apiToken || process.env.HF_TASKER_API_TOKEN || '';
  if (typeof apiToken !== 'string' || apiToken.length < 32) throw new Error('tasker_api_token_must_be_at_least_32_characters');

  const handlers = {
    'github.pr-monitor': createGitHubPrMonitorHandler(options.github || {}),
    ...(options.handlers || {})
  };
  const defaultLedgerPath = process.env.HF_TASKER_LEDGER_PATH || path.join(
    process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'state'),
    'HeavenzFire', 'Tasker', 'jobs.jsonl'
  );
  const tasker = options.tasker || createTasker({
    ledgerPath: options.ledgerPath || defaultLedgerPath,
    handlers,
    onEvent: options.onEvent || (event => {
      if (event.type !== 'job_succeeded' || !event.changeDetected) return;
      const notification = {
        event: 'tasker_change_detected',
        jobId: event.job.id,
        jobName: event.job.name,
        handler: event.job.handler,
        observedAt: event.job.lastRunAt
      };
      process.stdout.write(JSON.stringify(notification) + '\n');
      if (process.platform !== 'win32') return;
      const script = path.join(__dirname, 'notify-windows.ps1');
      const title = Buffer.from('HeavenzFire Tasker', 'utf8').toString('base64');
      const message = Buffer.from('Change detected: ' + event.job.name, 'utf8').toString('base64');
      execFile('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-WindowStyle', 'Hidden', '-File', script,
        '-TitleBase64', title, '-MessageBase64', message
      ], { windowsHide: true, timeout: 10000 }, error => {
        if (error) {
          process.stderr.write(JSON.stringify({ event: 'tasker_notification_failed', jobId: event.job.id, reason: String(error.message || 'notification_failed').slice(0, 160) }) + '\n');
        } else {
          process.stdout.write(JSON.stringify({ event: 'tasker_notification_submitted', jobId: event.job.id }) + '\n');
        }
      });
    })
  });

  const workerCoordinator = options.workerCoordinator || createWorkerCoordinator({
    ledgerPath: options.workerLedgerPath || ((options.ledgerPath || defaultLedgerPath) + '.workers'),
    taskTypes: options.workerTaskTypes || []
  });

  function json(res, status, value) {
    const body = JSON.stringify(value);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    res.end(body);
  }

  async function readBody(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > 16 * 1024) throw Object.assign(new Error('body_too_large'), { statusCode: 413 });
    }
    let body;
    try { body = JSON.parse(raw || '{}'); }
    catch { throw Object.assign(new Error('invalid_json'), { statusCode: 400 }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('json_object_required'), { statusCode: 400 });
    return body;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { ok: true, service: 'heavenzfire-tasker', version: '0.2.0', bind: host, port, handlers: Object.keys(handlers), workerProtocol: '0.1', workerTaskTypes: workerCoordinator.allowedTypes });
      }
      const workerMatch = url.pathname.match(/^\/api\/workers\/([0-9a-f-]{36})\/(heartbeat|claim|receipts)$/);
      if (workerMatch && req.method === 'POST') {
        const body = await readBody(req);
        const workerToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        try {
          if (workerMatch[2] === 'heartbeat') return json(res, 200, { worker: workerCoordinator.heartbeat(workerMatch[1], workerToken, body) });
          if (workerMatch[2] === 'claim') return json(res, 200, { assignment: workerCoordinator.claim(workerMatch[1], workerToken, body) });
          return json(res, 200, { task: workerCoordinator.receipt(workerMatch[1], workerToken, body) });
        } catch (error) {
          if (error.message === 'worker_unauthorized') return json(res, 401, { error: 'unauthorized' });
          return json(res, 409, { error: String(error.message || 'worker_request_failed').slice(0, 200) });
        }
      }
      const authorization = req.headers.authorization || '';
      if (!safeEqual(authorization, 'Bearer ' + apiToken)) {
        return json(res, 401, { error: 'unauthorized' });
      }
      if (req.method === 'GET' && url.pathname === '/api/workers') return json(res, 200, { workers: workerCoordinator.listWorkers() });
      if (req.method === 'POST' && url.pathname === '/api/workers/register') return json(res, 201, workerCoordinator.register(await readBody(req)));
      if (req.method === 'GET' && url.pathname === '/api/worker-tasks') return json(res, 200, { tasks: workerCoordinator.listTasks() });
      if (req.method === 'POST' && url.pathname === '/api/worker-tasks') return json(res, 201, { task: workerCoordinator.enqueue(await readBody(req)) });
      if (req.method === 'GET' && url.pathname === '/api/worker-audit') return json(res, 200, { events: workerCoordinator.listAudit(url.searchParams.get('limit')) });
      if (req.method === 'GET' && url.pathname === '/api/jobs') {
        return json(res, 200, { jobs: tasker.list() });
      }
      if (req.method === 'POST' && url.pathname === '/api/jobs') {
        const input = await readBody(req);
        const job = tasker.create(input);
        return json(res, 201, { job });
      }
      const match = url.pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})(?:\/(pause|resume|cancel|run-now))?$/);
      if (match && req.method === 'GET' && !match[2]) {
        const job = tasker.get(match[1]);
        return job ? json(res, 200, { job }) : json(res, 404, { error: 'job_not_found' });
      }
      if (match && req.method === 'POST' && match[2]) {
        if (match[2] === 'pause') return json(res, 200, { job: tasker.pause(match[1]) });
        if (match[2] === 'resume') return json(res, 200, { job: tasker.resume(match[1]) });
        if (match[2] === 'cancel') return json(res, 200, { job: tasker.cancel(match[1]) });
        if (match[2] === 'run-now') return json(res, 200, { job: await tasker.runNow(match[1]) });
      }
      return json(res, 404, { error: 'not_found' });
    } catch (error) {
      return json(res, error.statusCode || 400, { error: String(error.message || 'request_failed').slice(0, 240) });
    }
  });

  return Object.freeze({ server, tasker, workerCoordinator, host, port });
}

if (require.main === module) {
  const host = process.env.HF_TASKER_HOST || DEFAULT_HOST;
  const port = Number(process.env.HF_TASKER_PORT || DEFAULT_PORT);
  const app = createTaskerServer({ host, port });
  app.server.listen(port, host, () => {
    app.tasker.start();
    process.stdout.write(JSON.stringify({ event: 'tasker_listening', host, port, service: 'heavenzfire-tasker', version: '0.2.0' }) + '\n');
  });
  const shutdown = async () => {
    await app.tasker.stop();
    app.server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
module.exports = { createTaskerServer, safeEqual, DEFAULT_HOST, DEFAULT_PORT };
