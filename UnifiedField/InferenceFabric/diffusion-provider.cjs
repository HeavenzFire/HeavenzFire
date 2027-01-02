'use strict';

const { assertLoopbackUrl } = require('../EgressGateway/strict-local-policy.cjs');

const DEFAULT_URL = 'http://127.0.0.1:11830';
const DEFAULT_TIMEOUT_MS = 5000;

function createDiffusionProvider(options = {}) {
  const baseUrl = String(options.baseUrl || process.env.HEAVENZFIRE_DIFFUSION_URL || DEFAULT_URL).replace(/\/$/, '');
  const parsed = assertLoopbackUrl(baseUrl, 'diffusion_provider');
  if (parsed.pathname !== '/' || parsed.search) throw new Error('diffusion_provider_base_url_must_be_origin_only');
  const url = parsed.origin;
  const timeoutMs = Math.max(500, Math.min(Number(options.timeoutMs || process.env.HEAVENZFIRE_DIFFUSION_TIMEOUT_MS || DEFAULT_TIMEOUT_MS), 30000));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('diffusion_provider_fetch_unavailable');

  async function request(path, method = 'GET', body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url + path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      const raw = await response.text();
      let data;
      try { data = raw ? JSON.parse(raw) : {}; }
      catch { data = { error: raw.slice(0, 2000) }; }
      return { status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    url,
    health: () => request('/health'),
    models: () => request('/v1/models'),
    generate: (modality, body) => {
      if (!['image', 'video'].includes(modality)) throw new TypeError('diffusion_modality_invalid');
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TypeError('diffusion_request_must_be_object');
      const path = modality === 'image' ? '/v1/images/generations' : '/v1/videos/generations';
      // The engine service is plan-only unless execute is explicitly true.
      return request(path, 'POST', { ...body, execute: body.execute === true });
    }
  });
}

module.exports = { createDiffusionProvider };
