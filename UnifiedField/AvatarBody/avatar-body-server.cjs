'use strict';
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const manifest = require('../LocalOrchestrator/agent-manifest.json');
const { ROLES } = require('../QuantumLab/sixteen-role-orchestrator.cjs');
const { createAgentEmbodimentRegistry } = require('./agent-embodiment-registry.cjs');
const { createAgentBodyRuntime } = require('./agent-body-runtime.cjs');

// Loopback is the default. Container deployments may bind internally only when
// the operator explicitly requires a trusted proxy; Compose publishes host loopback only.
const requestedHost = process.env.HEAVENZFIRE_AVATAR_BODY_BIND_HOST || '127.0.0.1';
const trustedProxyOnly = process.env.HEAVENZFIRE_AVATAR_BODY_TRUSTED_PROXY_ONLY === 'true';
const HOST = requestedHost === '0.0.0.0' && trustedProxyOnly ? '0.0.0.0' : '127.0.0.1';
const PORT = Number(process.env.HEAVENZFIRE_AVATAR_BODY_PORT || 8799);
const stateRoot = process.env.HEAVENZFIRE_STATE_ROOT ||
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'HeavenzFire', 'state') ||
  process.env.XDG_STATE_HOME && path.join(process.env.XDG_STATE_HOME, 'heavenzfire') ||
  path.join(os.homedir(), '.local', 'state', 'heavenzfire');
const registryPath = process.env.HEAVENZFIRE_AGENT_EMBODIMENTS ||
  path.join(stateRoot, 'agent-embodiments.json');
const roleById = new Map(ROLES.map(role => [role.id, role]));
const registry = createAgentEmbodimentRegistry({
  filePath: registryPath,
  initialAgents: manifest.agents.map(agent => ({
    ...agent,
    title: roleById.get(agent.id)?.title || agent.id
  }))
});
const runtime = createAgentBodyRuntime({ registry });
const DEFAULT_AGENT_ID = 'architect';
const ORIGINS = new Set([
  'http://127.0.0.1:8800', 'http://localhost:8800',
  'http://127.0.0.1:8797', 'http://localhost:8797',
  'http://127.0.0.1:8799', 'http://localhost:8799'
]);

function send(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
  });
  res.end(JSON.stringify(value));
}
async function readJson(req, max = 16384) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk.toString('utf8');
    if (Buffer.byteLength(raw, 'utf8') > max) {
      const error = new Error('request_body_too_large');
      error.statusCode = 413;
      throw error;
    }
  }
  try { return JSON.parse(raw || '{}'); }
  catch {
    const error = new Error('invalid_json');
    error.statusCode = 400;
    throw error;
  }
}
function selectedAgent(url) { return url.searchParams.get('agentId') || DEFAULT_AGENT_ID; }
function missingAgent(result) { return result && result.error === 'agent_not_found'; }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
  const route = url.pathname;

  if (req.method === 'GET' && route === '/health') {
    return send(res, 200, {
      ok: true, service: 'heavenzfire-avatar-body', mode: 'simulated',
      host: HOST, port: PORT, agentCount: registry.list().length,
      registrySchema: require('./agent-embodiment-registry.cjs').SCHEMA,
      physicalActuationEnabled: false
    });
  }
  if (req.method === 'GET' && route === '/api/agents') {
    return send(res, 200, { ok: true, agents: runtime.listAgents() });
  }
  const embodimentMatch = route.match(/^\/api\/agents\/([a-z][a-z0-9-]{1,47})\/embodiment$/);
  if (req.method === 'GET' && embodimentMatch) {
    const identity = runtime.getEmbodiment(embodimentMatch[1]);
    return identity
      ? send(res, 200, { ok: true, agent: identity })
      : send(res, 404, { ok: false, error: 'agent_not_found' });
  }
  if (req.method === 'GET' && route === '/api/state') {
    const state = runtime.getState(selectedAgent(url));
    return state ? send(res, 200, { ok: true, state }) : send(res, 404, { ok: false, error: 'agent_not_found' });
  }
  if (req.method === 'GET' && route === '/api/events') {
    const cursor = url.searchParams.get('after') || '0';
    const events = runtime.getEvents(selectedAgent(url), /^\d+$/.test(cursor) ? Number(cursor) : 0);
    return events ? send(res, 200, { ok: true, events }) : send(res, 404, { ok: false, error: 'agent_not_found' });
  }
  if (req.method === 'GET' && route === '/api/observations') {
    const limit = url.searchParams.get('limit') || '20';
    const observations = runtime.getObservations(selectedAgent(url), /^\d+$/.test(limit) ? Number(limit) : 20);
    return observations ? send(res, 200, { ok: true, observations }) : send(res, 404, { ok: false, error: 'agent_not_found' });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
  if (req.headers.origin && !ORIGINS.has(req.headers.origin)) return send(res, 403, { ok: false, error: 'origin_not_allowed' });
  if (req.headers['content-type'] && !req.headers['content-type'].toLowerCase().includes('application/json')) {
    return send(res, 415, { ok: false, error: 'application_json_required' });
  }
  try {
    const input = await readJson(req);
    if (input.agentId !== undefined && typeof input.agentId !== 'string') return send(res, 400, { ok: false, error: 'agent_id_invalid' });
    const agentId = typeof input.agentId === 'string' ? input.agentId : DEFAULT_AGENT_ID;
    let result;
    if (route === '/api/perception') result = runtime.observe(agentId, input);
    else if (route === '/api/move') result = runtime.move(agentId, input);
    else if (route === '/api/hardware-status') result = runtime.setHardwareStatus(agentId, input);
    else return send(res, 404, { ok: false, error: 'not_found' });
    if (missingAgent(result)) return send(res, 404, result);
    return send(res, result.ok ? (route === '/api/perception' ? 201 : 200) : 400, result);
  } catch (error) {
    return send(res, error.statusCode || 400, { ok: false, error: error.message || 'request_failed' });
  }
});

server.listen(PORT, HOST, () => {
  console.log('HeavenzFire multi-agent Avatar Body listening at http://' + HOST + ':' + PORT);
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
process.on('SIGINT', () => server.close(() => process.exit(0)));
