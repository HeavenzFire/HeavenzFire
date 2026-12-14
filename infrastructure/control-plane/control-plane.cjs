'use strict';

const http = require('node:http');
const crypto = require('node:crypto');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8765;
const MAX_BODY_BYTES = 4096;

function tokenMatches(header, expected) {
  if (!expected || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const configured = Buffer.from(expected);
  return supplied.length === configured.length && crypto.timingSafeEqual(supplied, configured);
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let raw = '';
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        reject(Object.assign(new Error('request_too_large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (settled) return;
      try { resolve(JSON.parse(raw || '{}')); }
      catch { reject(Object.assign(new Error('invalid_json'), { statusCode: 400 })); }
    });
    req.on('error', error => { if (!settled) reject(error); });
  });
}

function planWorkload(request, providers = []) {
  const requested = request && request.requested_mode;
  if (requested !== 'CLASSICAL' && requested !== 'HYBRID') {
    return { route: 'REJECT', reason: 'unsupported_requested_mode' };
  }
  if (requested === 'CLASSICAL') {
    return { route: 'CLASSICAL_ONLY', reason: 'classical_execution_is_the_default' };
  }
  const quantum = providers.find(provider =>
    provider && provider.kind === 'quantum' &&
    provider.verified === true &&
    typeof provider.provider_id === 'string' &&
    typeof provider.interface_version === 'string' &&
    typeof provider.evidence_expires_at === 'number' &&
    provider.evidence_expires_at > Date.now()
  );
  if (!quantum) {
    return { route: 'CLASSICAL_ONLY', reason: 'no_currently_verified_quantum_provider' };
  }
  return {
    route: 'HYBRID_PROPOSAL',
    reason: 'verified_quantum_adapter_available',
    quantum_provider_id: quantum.provider_id,
    interface_version: quantum.interface_version,
    requires_classical_baseline: true,
    requires_human_approval: true
  };
}

function createControlPlaneServer(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const port = options.port === undefined ? DEFAULT_PORT : options.port;
  const token = options.token === undefined ? (process.env.HEAVENZFIRE_CONTROL_TOKEN || '') : String(options.token);
  const onlineVerifier = options.onlineVerifier;
  const providers = Array.isArray(options.providers) ? options.providers.slice() : [];
  const state = {
    service: 'heavenzfire-infrastructure-control-plane',
    version: '0.1.0',
    mode: 'OFFLINE',
    requested_mode: 'OFFLINE',
    online_evidence: null,
    capabilities: ['health', 'authenticated-state', 'offline-mode', 'workload-placement-proposal'],
    execution_enabled: false
  };

  if (host !== DEFAULT_HOST) throw new Error('control plane must bind to 127.0.0.1');

  const server = http.createServer(async (req, res) => {
    try {
      const requestHost = String(req.headers.host || '').toLowerCase();
      if (!/^127\\.0\\.0\\.1(?::\\d+)?$/.test(requestHost) && !/^localhost(?::\\d+)?$/.test(requestHost)) {
        return send(res, 400, { ok: false, error: 'invalid_host' });
      }
      if (state.mode === 'ONLINE' && state.online_evidence && state.online_evidence.expires_at <= Date.now()) {
        state.mode = 'OFFLINE';
        state.online_evidence = null;
      }
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(res, 200, {
          ok: true,
          service: state.service,
          version: state.version,
          bind: DEFAULT_HOST,
          mode: state.mode,
          execution_enabled: false
        });
      }

      if (!tokenMatches(req.headers.authorization, token)) {
        return send(res, token ? 401 : 503, { ok: false, error: token ? 'unauthorized' : 'control_token_not_configured' });
      }

      if (req.method === 'GET' && url.pathname === '/v1/state') {
        return send(res, 200, { ok: true, state: { ...state } });
      }

      if (req.method === 'POST' && url.pathname === '/v1/mode') {
        const body = await readJson(req);
        if (body.mode === 'OFFLINE') {
          state.mode = 'OFFLINE';
          state.requested_mode = 'OFFLINE';
          state.online_evidence = null;
          return send(res, 200, { ok: true, state: { ...state } });
        }
        if (body.mode !== 'ONLINE') {
          return send(res, 400, { ok: false, error: 'mode_must_be_OFFLINE_or_ONLINE' });
        }
        state.requested_mode = 'ONLINE';
        if (typeof onlineVerifier !== 'function') {
          state.mode = 'OFFLINE';
          state.online_evidence = null;
          return send(res, 409, { ok: false, error: 'online_verifier_not_configured', state: { ...state } });
        }
        let evidence = null;
        try { evidence = await onlineVerifier(); } catch { evidence = null; }
        if (!evidence || evidence.verified !== true || typeof evidence.checked_at !== 'string' || typeof evidence.expires_at !== 'number' || evidence.expires_at <= Date.now()) {
          state.mode = 'OFFLINE';
          state.online_evidence = null;
          return send(res, 409, { ok: false, error: 'online_evidence_missing_or_stale', state: { ...state } });
        }
        state.mode = 'ONLINE';
        state.online_evidence = {
          checked_at: evidence.checked_at,
          expires_at: evidence.expires_at,
          verifier: typeof evidence.verifier === 'string' ? evidence.verifier : 'injected-verifier'
        };
        return send(res, 200, { ok: true, state: { ...state } });
      }

      if (req.method === 'POST' && url.pathname === '/v1/plan') {
        const body = await readJson(req);
        return send(res, 200, { ok: true, plan: planWorkload(body, providers), execution_enabled: false });
      }

      return send(res, 404, { ok: false, error: 'not_found' });
    } catch (error) {
      if (!res.headersSent) send(res, error.statusCode || 500, { ok: false, error: error.message || 'internal_error' });
    }
  });

  return {
    server,
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        resolve(server.address());
      });
    }),
    close: () => new Promise((resolve, reject) => {
      if (!server.listening) return resolve();
      server.close(error => error ? reject(error) : resolve());
    })
  };
}

if (require.main === module) {
  const token = process.env.HEAVENZFIRE_CONTROL_TOKEN || '';
  if (!token) {
    process.stderr.write('HEAVENZFIRE_CONTROL_TOKEN is required; refusing to start.\\n');
    process.exitCode = 2;
  } else {
    const app = createControlPlaneServer();
    app.listen().then(address => {
      process.stdout.write('control-plane listening at http://' + address.address + ':' + address.port + '\\n');
    }).catch(error => {
      process.stderr.write('control-plane startup failed: ' + error.message + '\\n');
      process.exitCode = 1;
    });
  }
}

module.exports = { createControlPlaneServer, planWorkload, DEFAULT_HOST, DEFAULT_PORT };
