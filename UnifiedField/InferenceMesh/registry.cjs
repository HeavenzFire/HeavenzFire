'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
const byId = new Map(catalog.engines.map(item => [item.id, item]));
const suppliedById = new Map(catalog.suppliedBrains.map(item => [item.id, item]));

function assertLoopbackEndpoint(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('inference_endpoint_missing');
  let url;
  try { url = new URL(value); } catch { throw new Error('inference_endpoint_invalid'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('inference_endpoint_protocol_denied');
  if (url.username || url.password || url.search || url.hash) throw new Error('inference_endpoint_components_denied');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = host === 'localhost' || host === '::1' || (net.isIP(host) === 4 && host.startsWith('127.'));
  if (!loopback) throw new Error('inference_endpoint_not_loopback');
  return url;
}

function resolveEngine(engineId, env = process.env) {
  const item = byId.get(engineId);
  if (!item) throw new Error('inference_engine_unknown');
  const endpoint = env[item.endpointEnv];
  const url = assertLoopbackEndpoint(endpoint);
  return Object.freeze({
    id: item.id,
    kind: item.kind,
    capabilities: [...item.capabilities],
    transport: item.transport,
    endpoint: url.origin + url.pathname.replace(/\/$/, ''),
    sourceLicense: item.sourceLicense,
    modelLicense: item.modelLicense
  });
}

function resolveSuppliedBrain(brainId) {
  const item = suppliedById.get(brainId);
  if (!item) throw new Error('inference_supplied_brain_unknown');
  return Object.freeze({ id: item.id, provider: item.provider, kind: item.kind, networkCalls: false });
}

function buildRequest(engineId, task, payload, env = process.env) {
  const engine = resolveEngine(engineId, env);
  if (!['chat', 'embeddings', 'speech-to-text'].includes(task)) throw new Error('inference_task_unsupported');
  if (!engine.capabilities.includes(task)) throw new Error('inference_capability_missing');
  const base = new URL(engine.endpoint);
  const routes = {
    chat: engine.transport === 'ollama-http' ? '/api/chat' : '/v1/chat/completions',
    embeddings: '/v1/embeddings',
    'speech-to-text': '/v1/audio/transcriptions'
  };
  base.pathname = base.pathname.replace(/\/$/, '') + routes[task];
  return Object.freeze({ url: base.toString(), method: 'POST', body: payload });
}

module.exports = { catalog, assertLoopbackEndpoint, resolveEngine, resolveSuppliedBrain, buildRequest };
