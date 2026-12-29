'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePublicOnlineEndpoint,
  createPinnedHttpsRequestOptions
} = require('./swarm-advance.cjs');

function provider(hostname = 'inference.example.com') {
  return {
    id: 'dns-provenance',
    mode: 'online',
    endpoint: `https://${hostname}/v1`
  };
}

async function verifiedResolution(hostname = 'inference.example.com') {
  return resolvePublicOnlineEndpoint(provider(hostname), {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }]
  });
}

test('pinned HTTPS options reject a structurally valid but unverified DNS resolution', async () => {
  const genuine = await verifiedResolution();
  assert.equal(genuine.ok, true);

  const forged = {
    ok: true,
    code: 'DNS_PUBLIC_ADDRESSES_PINNED',
    hostname: genuine.hostname,
    addresses: genuine.addresses,
    lookup: genuine.lookup
  };

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider(), forged),
    { ok: false, code: 'PINNED_HTTPS_INPUT_REJECTED' }
  );
});

test('pinned HTTPS options reject a copied verified resolution object', async () => {
  const genuine = await verifiedResolution();
  const copied = { ...genuine };

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider(), copied),
    { ok: false, code: 'PINNED_HTTPS_INPUT_REJECTED' }
  );
});

test('a genuine DNS resolution cannot be reused for a different endpoint hostname', async () => {
  const genuine = await verifiedResolution('inference.example.com');

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider('other.example.net'), genuine),
    { ok: false, code: 'PINNED_HTTPS_RESOLUTION_MISMATCH' }
  );
});

test('only the genuine hostname-bound resolution produces frozen pinned HTTPS options', async () => {
  const genuine = await verifiedResolution();
  const result = createPinnedHttpsRequestOptions(provider(), genuine);

  assert.equal(result.ok, true);
  assert.equal(result.code, 'PINNED_HTTPS_OPTIONS_READY');
  assert.equal(result.options.hostname, 'inference.example.com');
  assert.equal(result.options.lookup, genuine.lookup);
  assert.equal(Object.isFrozen(result.options), true);
  assert.equal(Object.isFrozen(result.options.headers), true);
});
