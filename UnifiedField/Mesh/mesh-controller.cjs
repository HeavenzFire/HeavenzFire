'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { NodeRegistry } = require('./lib/registry.cjs');
const { createReplayGuard, verifyNodeRequest } = require('./lib/auth.cjs');

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      data += chunk;
      if (Buffer.byteLength(data) > limit) {
        reject(Object.assign(new Error('request body too large'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function createMeshController(options = {}) {
  const adminToken = options.adminToken || process.env.HF_MESH_ADMIN_TOKEN;
  if (typeof adminToken !== 'string' || adminToken.length < 32) {
    throw new Error('HF_MESH_ADMIN_TOKEN must be configured with at least 32 characters');
  }
  const registry = options.registry || new NodeRegistry(options.registryPath || path.join(process.cwd(), 'mesh-data', 'nodes.json'));
  const replayGuard = createReplayGuard(options.replayGuardOptions);
  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { ok: true, service: 'heavenzfire-mesh-controller', schema: 'heavenzfire.mesh-controller.v1' });
      }
      const rawBody = await readBody(req);
      const admin = safeEqual(req.headers.authorization, 'Bearer ' + adminToken);

      if (req.method === 'POST' && url.pathname === '/v1/nodes/enroll') {
        if (!admin) return send(401, { error: 'admin-auth-required' });
        const input = JSON.parse(rawBody || '{}');
        const node = registry.enroll(input.nodeId, input.publicKey, input.metadata);
        return send(201, { node });
      }

      if (req.method === 'GET' && url.pathname === '/v1/nodes') {
        if (!admin) return send(401, { error: 'admin-auth-required' });
        return send(200, { nodes: registry.list() });
      }

      const revokeMatch = url.pathname.match(/^\/v1\/nodes\/([a-zA-Z0-9._-]{1,96})\/revoke$/);
      if (req.method === 'POST' && revokeMatch) {
        if (!admin) return send(401, { error: 'admin-auth-required' });
        return registry.revoke(revokeMatch[1])
          ? send(200, { revoked: true, nodeId: revokeMatch[1] })
          : send(404, { error: 'node-not-found' });
      }

      if (req.method === 'POST' && url.pathname === '/v1/heartbeat') {
        const request = {
          nodeId: req.headers['x-hf-node-id'],
          timestamp: Number(req.headers['x-hf-timestamp']),
          nonce: req.headers['x-hf-nonce'],
          signature: req.headers['x-hf-signature'],
          method: req.method,
          path: url.pathname,
          body: rawBody
        };
        const result = verifyNodeRequest(registry, replayGuard, request);
        if (!result.ok) return send(401, { error: result.reason });
        registry.heartbeat(request.nodeId);
        return send(200, { ok: true, nodeId: request.nodeId });
      }

      return send(404, { error: 'not-found' });
    } catch (error) {
      return send(error.statusCode || 400, { error: error.statusCode === 413 ? 'request-too-large' : 'invalid-request', message: error.statusCode ? undefined : error.message });
    }
  });

  return {
    server,
    registry,
    listen(port = 18991, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve(server.address());
        });
      });
    },
    close() {
      return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  };
}

if (require.main === module) {
  const controller = createMeshController();
  const port = Number(process.env.HF_MESH_PORT || 18991);
  const host = process.env.HF_MESH_HOST || '127.0.0.1';
  controller.listen(port, host).then(address => {
    process.stdout.write('HeavenzFire Mesh Controller listening on ' + address.address + ':' + address.port + '\n');
  }).catch(error => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}

module.exports = { createMeshController };
