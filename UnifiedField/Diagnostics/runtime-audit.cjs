#!/usr/bin/env node
'use strict';

// Read-only local health audit. Never sends credentials or mutating requests.
const DEFAULT_ENDPOINTS = Object.freeze([
  { name: 'mcp', url: 'http://127.0.0.1:18888/health', service: 'heavenzfire-mcp' },
  { name: 'peerlink', url: 'http://127.0.0.1:18990/health', service: 'heavenzfire-peerlink-hub' },
  { name: 'orchestrator', url: 'http://127.0.0.1:18797/health', service: 'heavenzfire-local-16-agent-orchestrator' },
]);

function warningsFor(name, body) {
  const warnings = [];
  if (name === 'mcp' && body.shellEnabled === true) {
    warnings.push('shell-enabled: MCP exposes arbitrary local command execution');
  }
  if (name === 'peerlink' && body.worker_isolation_attested === false) {
    warnings.push('worker-isolation-unattested: worker isolation is not proven');
  }
  if (name === 'orchestrator' && Number.isInteger(body.maxParallel) && body.maxParallel < 2) {
    warnings.push('single-slot-capacity: configured execution concurrency is below 2');
  }
  return warnings;
}

async function auditRuntime({
  fetchImpl = globalThis.fetch,
  endpoints = DEFAULT_ENDPOINTS,
  timeoutMs = 1800,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  const results = await Promise.all(endpoints.map(async endpoint => {
    try {
      const response = await fetchImpl(endpoint.url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response || response.ok !== true) {
        return { name: endpoint.name, ok: false, error: `http-status:${response?.status ?? 'unknown'}` };
      }
      const body = await response.json();
      if (!body || body.ok !== true || body.service !== endpoint.service) {
        return { name: endpoint.name, ok: false, error: 'health-contract-mismatch' };
      }
      return {
        name: endpoint.name,
        ok: true,
        service: body.service,
        warnings: warningsFor(endpoint.name, body),
        ...(endpoint.name === 'orchestrator' ? {
          agentRoles: Number.isInteger(body.agentRoles) ? body.agentRoles : null,
          maxParallel: Number.isInteger(body.maxParallel) ? body.maxParallel : null,
          activeRuns: Number.isInteger(body.activeRuns) ? body.activeRuns : null,
        } : {}),
        ...(endpoint.name === 'peerlink' ? {
          peersOnline: Number.isInteger(body.peers_online) ? body.peers_online : null,
          activeLeases: Number.isInteger(body.active_leases) ? body.active_leases : null,
        } : {}),
        ...(endpoint.name === 'mcp' ? { shellEnabled: body.shellEnabled === true } : {}),
      };
    } catch (error) {
      return {
        name: endpoint.name,
        ok: false,
        error: error?.name === 'TimeoutError' || error?.name === 'AbortError'
          ? 'request-timeout'
          : 'request-failed',
      };
    }
  }));
  return {
    schemaVersion: 1,
    readOnly: true,
    ok: results.every(result => result.ok),
    checked: results.length,
    passed: results.filter(result => result.ok).length,
    failed: results.filter(result => !result.ok).length,
    warningCount: results.reduce((sum, result) => sum + (result.warnings?.length || 0), 0),
    results,
  };
}

module.exports = { DEFAULT_ENDPOINTS, auditRuntime, warningsFor };

if (require.main === module) {
  auditRuntime().then(report => {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.ok) process.exitCode = 1;
  }).catch(() => {
    process.stderr.write('runtime audit failed\n');
    process.exitCode = 1;
  });
}
