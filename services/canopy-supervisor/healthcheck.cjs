'use strict';
const endpoint = process.env.HF_CANOPY_HEALTH_URL || 'http://127.0.0.1:18994/health';
const timeoutMs = Math.max(250, Math.min(Number(process.env.HF_HEALTH_TIMEOUT_MS || 2000), 10000));
async function check(url = endpoint, fetchImpl = globalThis.fetch) {
  const target = new URL(url);
  if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(target.hostname.toLowerCase()) || target.username || target.password || target.search || target.hash) throw new Error('health_target_must_be_loopback_http');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(target, { method: 'GET', redirect: 'error', signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('health_http_' + response.status);
    const body = await response.json();
    if (!body || body.ok !== true || body.healthy !== true) throw new Error('supervisor_unhealthy');
    return { ok: true, service: body.service || 'canopy-process-guardian' };
  } finally { clearTimeout(timer); }
}
async function waitForHealthy(url = endpoint, options = {}) {
  const deadline = Date.now() + Math.max(1000, Math.min(Number(options.waitMs || 30000), 120000));
  let lastError;
  while (Date.now() < deadline) {
    try { return await check(url, options.fetchImpl || globalThis.fetch); }
    catch (error) { lastError = error; await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  throw lastError || new Error('health_timeout');
}
module.exports = { check, waitForHealthy };
if (require.main === module) {
  const run = process.argv.includes('--wait') ? waitForHealthy() : check();
  run.then(result => process.stdout.write(JSON.stringify(result) + '\n')).catch(error => {
    process.stderr.write(String(error.message || error).replace(/[^a-zA-Z0-9_.-]/g, '_') + '\n');
    process.exitCode = 1;
  });
}
