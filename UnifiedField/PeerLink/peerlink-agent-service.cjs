'use strict';

const http = require('node:http');
const { createPeerLinkAgent } = require('./peerlink-agent.cjs');

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function createPeerLinkAgentService(options = {}) {
  const host = options.host || process.env.HF_PEERLINK_AGENT_HOST || '127.0.0.1';
  const port = Number(options.port ?? process.env.HF_PEERLINK_AGENT_PORT ?? 18995);
  const retryDelayMs = Math.max(250, Math.min(Number(options.retryDelayMs || 2000), 30000));
  if (!LOOPBACK.has(host.toLowerCase())) throw new Error('peerlink_agent_health_must_bind_loopback');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('peerlink_agent_port_invalid');

  const agentOptions = { ...(options.agentOptions || {}) };
  const configuredTimeout = options.timeoutMs ?? agentOptions.timeoutMs ?? process.env.HF_PEERLINK_TIMEOUT_MS;
  if (configuredTimeout !== undefined) {
    const timeoutMs = Number(configuredTimeout);
    if (Number.isFinite(timeoutMs)) agentOptions.timeoutMs = Math.max(1000, Math.min(timeoutMs, 120000));
  }
  const agentFactory = options.createAgent || createPeerLinkAgent;
  const agent = options.agent || agentFactory(agentOptions);
  let stopping = false;
  let running = false;
  let lastError = null;
  let loopPromise = null;

  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/health') {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: false, error: 'not_found' }));
      return;
    }
    const connected = agent.connected === true;
    const body = {
      ok: true,
      service: 'peerlink-agent',
      peer_id: agent.peerId || null,
      running,
      connected,
      healthy: running && connected,
      lastError
    };
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    res.end(JSON.stringify(body));
  });

  async function runLoop() {
    while (!stopping) {
      try {
        if (!agent.connected) await agent.connect();
        lastError = null;
        await agent.run({ intervalMs: options.intervalMs });
      } catch (error) {
        lastError = String(error && (error.code || error.message) || 'worker_loop_failed').slice(0, 120);
        if (!stopping) await new Promise(resolve => setTimeout(resolve, retryDelayMs));
      }
    }
  }

  return Object.freeze({
    server,
    listen() {
      return new Promise((resolve, reject) => {
        const onError = error => { server.off('listening', onListening); reject(error); };
        const onListening = () => {
          server.off('error', onError);
          running = true;
          loopPromise = runLoop().catch(error => {
            lastError = String(error && (error.code || error.message) || 'worker_loop_failed').slice(0, 120);
          });
          resolve(server.address());
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    async close() {
      if (stopping) return;
      stopping = true;
      running = false;
      if (typeof agent.stop === 'function') agent.stop();
      if (server.listening) {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
      if (loopPromise) {
        let timeout;
        await Promise.race([
          loopPromise,
          new Promise(resolve => { timeout = setTimeout(resolve, retryDelayMs + 100); })
        ]);
        if (timeout) clearTimeout(timeout);
      }
    },
    get stopping() { return stopping; }
  });
}

async function main() {
  const service = createPeerLinkAgentService();
  const address = await service.listen();
  process.stdout.write(JSON.stringify({
    event: 'peerlink_agent_service_ready',
    host: address.address,
    port: address.port
  }) + '\n');
  const stop = () => service.close().finally(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({
      event: 'peerlink_agent_service_failed',
      code: error.code || 'startup_error',
      message: error.message
    }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { createPeerLinkAgentService };
