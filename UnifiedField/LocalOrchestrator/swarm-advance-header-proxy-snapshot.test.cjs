'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePublicOnlineEndpoint,
  createPinnedHttpsRequestOptions
} = require('./swarm-advance.cjs');

const provider = {
  id: 'header-proxy-snapshot',
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

async function verifiedResolution() {
  return resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }]
  });
}

test('pinned HTTPS rejects a header proxy whose prototype trap throws', async () => {
  const resolution = await verifiedResolution();
  const headers = new Proxy({}, {
    getPrototypeOf() {
      throw new Error('prototype trap');
    }
  });

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider, resolution, { headers }),
    { ok: false, code: 'PINNED_HTTPS_OPTIONS_INVALID' }
  );
});

test('pinned HTTPS rejects a header proxy whose ownKeys trap throws', async () => {
  const resolution = await verifiedResolution();
  const headers = new Proxy({}, {
    ownKeys() {
      throw new Error('ownKeys trap');
    }
  });

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider, resolution, { headers }),
    { ok: false, code: 'PINNED_HTTPS_OPTIONS_INVALID' }
  );
});

test('pinned HTTPS rejects a header proxy whose descriptor trap throws', async () => {
  const resolution = await verifiedResolution();
  const headers = new Proxy({ 'content-type': 'application/json' }, {
    getOwnPropertyDescriptor() {
      throw new Error('descriptor trap');
    }
  });

  assert.deepEqual(
    createPinnedHttpsRequestOptions(provider, resolution, { headers }),
    { ok: false, code: 'PINNED_HTTPS_OPTIONS_INVALID' }
  );
});
