'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectAzrael, AZRAEL_BASE } = require('./azrael-integration.cjs');

function mockFetch(payloads) {
  return async (url) => {
    assert.ok(url.startsWith(AZRAEL_BASE));
    const route = url.slice(AZRAEL_BASE.length);
    const body = payloads[route];
    if (!body) throw new Error('unexpected_route');
    return { ok: true, json: async () => body };
  };
}
const ledger = { valid: true, checked: 289, head: 'a'.repeat(64) };
const health = { mode: 'contained-simulation', registryCount: 144, containedCount: 144, ledger, boundary: { exec: 'DENIED', network: 'DENIED', externalPresenceClaims: false } };
const registry = { records: [
  ...Array.from({ length: 72 }, (_, i) => ({ id: 'goetia-' + i, group: 'Goetia' })),
  ...Array.from({ length: 72 }, (_, i) => ({ id: 'shem-' + i, group: 'Shem HaMephorash' }))
] };

test('reports healthy only when registry, containment, default-deny boundary, and ledger agree', async () => {
  const result = await inspectAzrael({ fetchImpl: mockFetch({ '/health': health, '/api/ledger/verify': ledger, '/api/registry': registry }) });
  assert.equal(result.ok, true);
  assert.equal(result.registry.total, 144);
  assert.equal(result.registry.groups.goetia, 72);
  assert.equal(result.registry.groups.shemHaMephorash, 72);
  assert.equal(result.azraelLedger.entries, 289);
  assert.equal(result.mode, 'read-only-observation');
});

test('degrades when a source ledger disagrees with health', async () => {
  const result = await inspectAzrael({ fetchImpl: mockFetch({ '/health': health, '/api/ledger/verify': { ...ledger, head: 'b'.repeat(64) }, '/api/registry': registry }) });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'degraded');
  assert.equal(result.azraelLedger.consistentWithHealth, false);
});

test('degrades when the default-deny boundary is not intact', async () => {
  const result = await inspectAzrael({ fetchImpl: mockFetch({ '/health': { ...health, boundary: { ...health.boundary, network: 'ALLOWED' } }, '/api/ledger/verify': ledger, '/api/registry': registry }) });
  assert.equal(result.ok, false);
});

test('does not turn an unavailable source into evidence', async () => {
  const result = await inspectAzrael({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'unavailable');
  assert.match(result.linkage, /not treated as evidence/);
});
