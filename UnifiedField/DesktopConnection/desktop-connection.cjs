'use strict';

const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const { isIP } = require('node:net');

const DEFAULTS = Object.freeze({
  unifiedfield: { kind: 'http', url: 'http://127.0.0.1:8765/health' },
  peerlink: { kind: 'http', url: 'http://127.0.0.1:18990/health' },
  orchestrator: { kind: 'http', url: 'http://127.0.0.1:18797/health' },
  ollama: { kind: 'http', url: 'http://127.0.0.1:11434/api/tags' }
});

function isLoopback(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  const family = isIP(h);
  if (family === 4) return h.startsWith('127.');
  if (family === 6) return h === '::1';
  return false;
}

function validateLoopbackUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !isLoopback(url.hostname)) {
    throw new Error('probe_url_must_be_http_loopback');
  }
  if (url.username || url.password) throw new Error('probe_url_must_not_contain_credentials');
  return url;
}

function httpProbe(value, timeoutMs = 1800) {
  const url = validateLoopbackUrl(value);
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    const req = transport.request(url, { method: 'GET', timeout: timeoutMs, headers: { accept: 'application/json,text/plain;q=0.5' } }, (res) => {
      const status = res.statusCode || 0;
      res.resume();
      resolve({ reachable: status >= 200 && status < 500, http_status: status });
    });
    req.on('timeout', () => req.destroy(new Error('probe_timeout')));
    req.on('error', () => resolve({ reachable: false, error: 'connection_failed' }));
    req.end();
  });
}

function tcpProbe(host, port, timeoutMs = 1200) {
  if (!isLoopback(host)) throw new Error('probe_host_must_be_loopback');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid_probe_port');
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const finish = (reachable) => {
      socket.destroy();
      resolve({ reachable });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function runHealthChecks(env = process.env) {
  const targets = { ...DEFAULTS };
  if (env.HF_ORCHESTRATOR_URL) targets.orchestrator = { kind: 'http', url: env.HF_ORCHESTRATOR_URL };
  if (env.HF_POLLER_URL) targets.poller = { kind: 'http', url: env.HF_POLLER_URL };
  const results = [];
  for (const [name, target] of Object.entries(targets)) {
    let result;
    try {
      result = target.kind === 'tcp'
        ? await tcpProbe(target.host, target.port)
        : await httpProbe(target.url);
      results.push({ name, status: result.reachable ? 'REACHABLE' : 'UNREACHABLE', ...(result.http_status ? { http_status: result.http_status } : {}) });
    } catch (error) {
      results.push({ name, status: 'CONFIG_ERROR', error: error.message });
    }
  }
  return { protocol: 'heavenzfire.desktop-health.v1', checked_at_utc: new Date().toISOString(), results };
}

if (require.main === module) {
  runHealthChecks().then((report) => {
    process.stdout.write(JSON.stringify(report) + '\n');
    if (report.results.some((r) => r.status !== 'REACHABLE')) process.exitCode = 1;
  }).catch(() => {
    process.stderr.write('desktop_health_failed\n');
    process.exitCode = 1;
  });
}

module.exports = { DEFAULTS, isLoopback, validateLoopbackUrl, httpProbe, tcpProbe, runHealthChecks };
