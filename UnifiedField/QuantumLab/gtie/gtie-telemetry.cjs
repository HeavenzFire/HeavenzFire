'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_ENDPOINTS = Object.freeze({
  orchestrator: 'http://127.0.0.1:18797/health',
  gtie: 'http://127.0.0.1:18798/health'
});

function finiteNonNegative(value) {
  return Number.isFinite(value) && value >= 0;
}
function occupancy(active, limit) {
  if (!finiteNonNegative(active) || !finiteNonNegative(limit) || limit <= 0) return null;
  return Math.max(0, Math.min(1, active / limit));
}
async function probe(name, url, fetchImpl, timeoutMs) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { method: 'GET', signal: controller.signal, headers: { accept: 'application/json' } });
    const latencyMs = Number((performance.now() - started).toFixed(3));
    if (!response.ok) return { name, url, ok: false, status: response.status, latencyMs, error: 'http_error' };
    const body = await response.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { name, url, ok: false, status: response.status, latencyMs, error: 'invalid_health_payload' };
    return { name, url, ok: body.ok === true, status: response.status, latencyMs, health: body };
  } catch (error) {
    return { name, url, ok: false, latencyMs: Number((performance.now() - started).toFixed(3)), error: error.name === 'AbortError' ? 'probe_timeout' : 'probe_failed' };
  } finally {
    clearTimeout(timer);
  }
}
async function collectSnapshot(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch_implementation_required');
  const endpoints = { ...DEFAULT_ENDPOINTS, ...(options.endpoints || {}) };
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs >= 100 && options.timeoutMs <= 10000 ? options.timeoutMs : 1500;
  const observedAt = new Date(options.now === undefined ? Date.now() : options.now).toISOString();
  const [orchestrator, gtie] = await Promise.all([
    probe('orchestrator', endpoints.orchestrator, fetchImpl, timeoutMs),
    probe('gtie', endpoints.gtie, fetchImpl, timeoutMs)
  ]);
  const o = orchestrator.health || {};
  const g = gtie.health || {};
  const orchestratorUtilization = orchestrator.ok ? occupancy(o.activeRuns, o.maxParallel) : null;
  const gtieUtilization = gtie.ok ? occupancy(g.inference && g.inference.active, g.inference && g.inference.limit) : null;
  const dispatch = orchestrator.ok && o.dispatchTelemetry && o.dispatchTelemetry.schemaVersion === 1 ? o.dispatchTelemetry : null;
  const roleStates = dispatch && dispatch.roleStates && typeof dispatch.roleStates === 'object' && !Array.isArray(dispatch.roleStates) ? dispatch.roleStates : null;
  return {
    schemaVersion: 1,
    observedAt,
    collector: 'heavenzfire-gtie-telemetry',
    services: { orchestrator, gtie },
    orchestratorDispatch: dispatch ? {
      schemaVersion: dispatch.schemaVersion,
      mode: dispatch.mode || null,
      activeRuns: finiteNonNegative(dispatch.activeRuns) ? dispatch.activeRuns : null,
      waitingRuns: finiteNonNegative(dispatch.waitingRuns) ? dispatch.waitingRuns : null,
      waitingRunsAvailable: dispatch.waitingRunsAvailable === true,
      acceptedRuns: finiteNonNegative(dispatch.acceptedRuns) ? dispatch.acceptedRuns : null,
      completedRuns: finiteNonNegative(dispatch.completedRuns) ? dispatch.completedRuns : null,
      failedRuns: finiteNonNegative(dispatch.failedRuns) ? dispatch.failedRuns : null,
      rejectedBusyRuns: finiteNonNegative(dispatch.rejectedBusyRuns) ? dispatch.rejectedBusyRuns : null,
      activeRoles: finiteNonNegative(dispatch.activeRoles) ? dispatch.activeRoles : null,
      pendingUndispatchedRoles: finiteNonNegative(dispatch.pendingUndispatchedRoles) ? dispatch.pendingUndispatchedRoles : null,
      roleStates
    } : null,
    aggregate: {
      orchestratorActiveRuns: orchestrator.ok && finiteNonNegative(o.activeRuns) ? o.activeRuns : null,
      orchestratorConcurrencyLimit: orchestrator.ok && finiteNonNegative(o.maxParallel) ? o.maxParallel : null,
      orchestratorConcurrencyUtilization: orchestratorUtilization,
      orchestratorRoleDispatchAvailable: Boolean(dispatch && roleStates),
      orchestratorActiveRoles: dispatch && finiteNonNegative(dispatch.activeRoles) ? dispatch.activeRoles : null,
      orchestratorPendingUndispatchedRoles: dispatch && finiteNonNegative(dispatch.pendingUndispatchedRoles) ? dispatch.pendingUndispatchedRoles : null,
      orchestratorRejectedBusyRuns: dispatch && finiteNonNegative(dispatch.rejectedBusyRuns) ? dispatch.rejectedBusyRuns : null,
      orchestratorAcceptedRuns: dispatch && finiteNonNegative(dispatch.acceptedRuns) ? dispatch.acceptedRuns : null,
      orchestratorCompletedRuns: dispatch && finiteNonNegative(dispatch.completedRuns) ? dispatch.completedRuns : null,
      gtieActiveInferences: gtie.ok && g.inference && finiteNonNegative(g.inference.active) ? g.inference.active : null,
      gtieInferenceLimit: gtie.ok && g.inference && finiteNonNegative(g.inference.limit) ? g.inference.limit : null,
      gtieInferenceUtilization: gtieUtilization
    },
    routingSafety: {
      roleDispatchAvailable: Boolean(dispatch && roleStates),
      laneSpecificLoadAvailable: false,
      queueDepthAvailable: false,
      queueWaitAvailable: false,
      recommendation: 'Role dispatch state is observable, but it is not GTIE lane pressure or a waiting queue; do not apply it as a per-lane routing penalty.'
    }
  };
}
function validateSnapshot(snapshot, maxAgeMs = 5000, now = Date.now()) {
  if (!snapshot || snapshot.schemaVersion !== 1 || !Number.isFinite(Date.parse(snapshot.observedAt))) return { valid: false, reason: 'invalid_snapshot' };
  const ageMs = now - Date.parse(snapshot.observedAt);
  if (ageMs < -1000 || ageMs > maxAgeMs) return { valid: false, reason: 'stale_snapshot', ageMs };
  if (!snapshot.services || !snapshot.services.orchestrator || !snapshot.services.gtie) return { valid: false, reason: 'missing_service_records', ageMs };
  return { valid: true, ageMs };
}
function main() {
  collectSnapshot().then(snapshot => {
    const dir = path.join(__dirname, 'reports');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = snapshot.observedAt.replace(/[:.]/g, '-');
    const reportPath = path.join(dir, 'telemetry-' + stamp + '.json');
    fs.writeFileSync(reportPath, JSON.stringify(snapshot, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    process.stdout.write(JSON.stringify({ report: reportPath, observedAt: snapshot.observedAt, orchestratorOk: snapshot.services.orchestrator.ok, gtieOk: snapshot.services.gtie.ok, aggregate: snapshot.aggregate, routingSafety: snapshot.routingSafety }, null, 2) + '\n');
    if (!snapshot.services.orchestrator.ok || !snapshot.services.gtie.ok) process.exitCode = 1;
  }).catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
}
if (require.main === module) main();
module.exports = { DEFAULT_ENDPOINTS, collectSnapshot, occupancy, validateSnapshot };
