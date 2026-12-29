'use strict';

/**
 * Minimal Cloudflare-edge HTTP contract.
 *
 * This module deliberately has no dispatch, shell, filesystem, model, or
 * Cloudflare-account integration. Injected readers are read-only functions.
 */
function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !left || !right) return false;
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left.charCodeAt(i % left.length) || 0) ^ (right.charCodeAt(i % right.length) || 0);
  }
  return mismatch === 0;
}

function authorized(request, token) {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer ([^\s]+)$/.exec(header);
  return Boolean(match && constantTimeEqual(match[1], token));
}

function createEdgeHandler({ token, readStatus, readJob } = {}) {
  return async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/health' && request.method === 'GET') {
      return json({ status: 'ok' }, 200);
    }

    const statusRoute = path === '/v1/status';
    const jobMatch = /^\/v1\/jobs\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(path);
    const createRoute = path === '/v1/jobs';

    if (!statusRoute && !jobMatch && !createRoute) {
      return json({ error: 'not_found' }, 404);
    }

    if (!authorized(request, token)) {
      return json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' });
    }

    if (createRoute && request.method === 'POST') {
      return json({
        error: 'zdh_dispatch_not_connected',
        accepted: false,
        execution_started: false,
      }, 503);
    }

    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405, { allow: 'GET' });
    }

    try {
      if (statusRoute) {
        if (typeof readStatus !== 'function') return json({ error: 'status_unavailable' }, 503);
        return json({ ok: true, data: await readStatus() }, 200);
      }

      if (jobMatch) {
        if (typeof readJob !== 'function') return json({ error: 'job_lookup_unavailable' }, 503);
        const job = await readJob(jobMatch[1]);
        if (job == null) return json({ error: 'job_not_found' }, 404);
        return json({ ok: true, data: job }, 200);
      }
    } catch {
      return json({ error: 'read_failed' }, 503);
    }

    return json({ error: 'not_found' }, 404);
  };
}

module.exports = { createEdgeHandler };
