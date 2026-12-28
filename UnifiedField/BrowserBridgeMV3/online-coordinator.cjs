'use strict';

const http = require('node:http');
const { WorkerFleet } = require('./fleet.cjs');
const { SwarmCoordinator } = require('./swarm-coordinator.cjs');

function createOnlineCoordinator({
  token,
  port = 18820,
  host = '127.0.0.1',
  fleet = new WorkerFleet(),
  evidencePath = process.env.HF_ONLINE_FLEET_EVIDENCE_PATH
} = {}) {
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error('HF_ONLINE_FLEET_TOKEN must be 32+ characters.');
  }
  const swarm = new SwarmCoordinator({ fleet, evidencePath });
  const server = http.createServer((req, res) => {
    const send = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(obj));
    };
    if (req.headers.authorization !== 'Bearer ' + token) {
      return send(401, { ok: false, error: { code: 'UNAUTHORIZED' } });
    }
    if (req.method === 'GET' && req.url === '/v1/metrics') {
      return send(200, {
        ok: true,
        data: { ...fleet.metrics(), swarm: swarm.metrics(), evidenceConfigured: Boolean(evidencePath) }
      });
    }
    if (req.method !== 'POST') return send(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED' } });
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > 8192) req.destroy();
    });
    req.on('end', () => {
      let params;
      try {
        params = JSON.parse(body || '{}');
      } catch {
        return send(400, { ok: false, error: { code: 'INVALID_JSON' } });
      }
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        return send(400, { ok: false, error: { code: 'INVALID_REQUEST' } });
      }
      let result;
      try {
        if (req.url === '/v1/register') result = fleet.registerOnline(params.workerId, params.capabilities || []);
        else if (req.url === '/v1/heartbeat') result = fleet.heartbeatOnline(params.workerId);
        else if (req.url === '/v1/route') result = fleet.route(params.task || {});
        else if (req.url === '/v1/complete') result = fleet.complete(params.workerId, { failed: params.failed === true });
        else if (req.url === '/v1/local/register') result = fleet.registerLocal(params.workerId);
        else if (req.url === '/v1/local/start') result = fleet.startLocal(params.workerId);
        else if (req.url === '/v1/local/stop') result = fleet.stopLocal(params.workerId);
        else if (req.url === '/v1/work') result = swarm.submitWork(params.work || {});
        else if (req.url === '/v1/claim') result = swarm.claim(params.workerId);
        else if (req.url === '/v1/ack') result = swarm.acknowledge(params);
        else if (req.url === '/v1/review') result = swarm.crossCheck(params);
        else if (req.url === '/v1/grade') result = swarm.grade(params.taskId);
        else if (req.url === '/v1/sweep') result = swarm.sweep();
        else return send(404, { ok: false, error: { code: 'NOT_FOUND' } });
      } catch (error) {
        return send(500, { ok: false, error: { code: error.code || 'COORDINATOR_FAILURE', message: error.message } });
      }
      if (result.ok) return send(200, { ok: true, data: result });
      const status = ['LOCAL_WORKER_CAP_REACHED', 'LOCAL_ACTIVE_CAP_REACHED', 'ONLINE_REGISTRY_FULL',
        'ONLINE_BACKPRESSURE_FULL', 'ONLINE_TASK_HISTORY_FULL'].includes(result.code) ? 429
        : result.code === 'EVIDENCE_STORE_UNCONFIGURED' ? 503
          : result.code === 'EVIDENCE_WRITE_FAILED' ? 500
          : result.code === 'TASK_ID_CONFLICT' || result.code === 'DUPLICATE_REVIEW' ? 409 : 400;
      return send(status, { ok: false, error: { code: result.code, cap: result.cap, message: result.message } });
    });
  });
  return {
    fleet,
    swarm,
    server,
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve(server.address()));
    }),
    close: () => new Promise(resolve => server.close(resolve))
  };
}

if (require.main === module) {
  const coordinator = createOnlineCoordinator({
    token: process.env.HF_ONLINE_FLEET_TOKEN || '',
    host: process.env.HF_ONLINE_FLEET_HOST || '127.0.0.1',
    port: Number(process.env.HF_ONLINE_FLEET_PORT || 18820)
  });
  coordinator.listen()
    .then(address => process.stderr.write('Online fleet coordinator listening ' + address.address + ':' + address.port + '; use authenticated TLS reverse proxy for remote access.\n'))
    .catch(error => {
      process.stderr.write(String(error) + '\n');
      process.exitCode = 1;
    });
}

module.exports = { createOnlineCoordinator };
