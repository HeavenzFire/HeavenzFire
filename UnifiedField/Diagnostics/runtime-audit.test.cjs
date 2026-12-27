'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_ENDPOINTS, auditRuntime, warningsFor } = require('./runtime-audit.cjs');

function response(body, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

test('defines only loopback GET health endpoints', () => {
  assert.equal(DEFAULT_ENDPOINTS.length, 3);
  for (const endpoint of DEFAULT_ENDPOINTS) {
    assert.match(endpoint.url, /^http:\/\/127\.0\.0\.1:\d+\/health$/);
    assert.equal(endpoint.service.length > 0, true);
  }
});

test('passes all three valid health contracts', async () => {
  const fetchImpl = async url => {
    const endpoint = DEFAULT_ENDPOINTS.find(item => item.url === url);
    return response({ ok: true, service: endpoint.service });
  };
  const report = await auditRuntime({ fetchImpl });
  assert.equal(report.ok, true);
  assert.equal(report.checked, 3);
  assert.equal(report.passed, 3);
  assert.equal(report.failed, 0);
  assert.equal(report.readOnly, true);
});

test('reports non-2xx responses without parsing bodies', async () => {
  const report = await auditRuntime({ fetchImpl: async () => response({}, false, 503) });
  assert.equal(report.failed, 3);
  assert.equal(report.results[0].error, 'http-status:503');
});

test('rejects service identity mismatch', async () => {
  const report = await auditRuntime({ fetchImpl: async () => response({ ok: true, service: 'wrong-service' }) });
  assert.equal(report.failed, 3);
  assert.equal(report.results[0].error, 'health-contract-mismatch');
});

test('rejects a false health flag', async () => {
  const report = await auditRuntime({ fetchImpl: async () => response({ ok: false, service: 'heavenzfire-mcp' }) });
  assert.equal(report.failed, 3);
});

test('contains network failures and does not leak exception text', async () => {
  const report = await auditRuntime({ fetchImpl: async () => { throw new Error('private detail'); } });
  assert.equal(report.failed, 3);
  assert.equal(report.results[0].error, 'request-failed');
  assert.equal(JSON.stringify(report).includes('private detail'), false);
});

test('flags MCP shell exposure as a warning, not a health failure', () => {
  const warnings = warningsFor('mcp', { shellEnabled: true });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /shell-enabled/);
});

test('flags unattested PeerLink worker isolation', () => {
  assert.match(warningsFor('peerlink', { worker_isolation_attested: false })[0], /unattested/);
});

test('flags single-slot orchestrator capacity', () => {
  assert.match(warningsFor('orchestrator', { maxParallel: 1 })[0], /single-slot/);
});

test('does not warn when security and capacity indicators are clear', () => {
  assert.deepEqual(warningsFor('mcp', { shellEnabled: false }), []);
  assert.deepEqual(warningsFor('peerlink', { worker_isolation_attested: true }), []);
  assert.deepEqual(warningsFor('orchestrator', { maxParallel: 4 }), []);
});

test('reports compact orchestrator and peerlink measurements', async () => {
  const fetchImpl = async url => {
    if (url.includes(':18797/')) return response({
      ok: true, service: 'heavenzfire-local-16-agent-orchestrator',
      agentRoles: 16, maxParallel: 1, activeRuns: 0,
    });
    if (url.includes(':18990/')) return response({
      ok: true, service: 'heavenzfire-peerlink-hub', peers_online: 1,
      active_leases: 0, worker_isolation_attested: false,
    });
    return response({ ok: true, service: 'heavenzfire-mcp', shellEnabled: true });
  };
  const report = await auditRuntime({ fetchImpl });
  assert.deepEqual(report.results[1].peersOnline, 1);
  assert.deepEqual(report.results[1].activeLeases, 0);
  assert.deepEqual(report.results[2].agentRoles, 16);
  assert.deepEqual(report.results[2].maxParallel, 1);
  assert.deepEqual(report.results[2].activeRuns, 0);
  assert.equal(report.warningCount, 3);
});

test('rejects invalid fetch implementation', async () => {
  await assert.rejects(() => auditRuntime({ fetchImpl: null }), /fetchImpl/);
});
