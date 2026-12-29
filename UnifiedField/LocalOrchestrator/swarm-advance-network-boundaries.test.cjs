'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePublicOnlineEndpoint, isPublicOnlineHost } = require('./swarm-advance.cjs');

const provider = {
  id: 'boundary-test',
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

async function resolve(addresses) {
  return resolvePublicOnlineEndpoint(provider, {
    lookup: async () => addresses.map(address => ({
      address,
      family: address.includes(':') ? 6 : 4
    }))
  });
}

test('public IPv4 controls remain eligible for pinned online resolution', async () => {
  for (const address of ['1.1.1.1', '8.8.8.8', '9.9.9.9', '208.67.222.222']) {
    const result = await resolve([address]);
    assert.equal(result.ok, true, address);
    assert.deepEqual(result.addresses, [{ address, family: 4 }]);
    assert.equal(typeof result.lookup, 'function');
  }
});

test('special-purpose IPv4 ranges fail closed at representative boundaries', async () => {
  const blocked = [
    '0.0.0.0', '0.255.255.255',
    '10.0.0.0', '10.255.255.255',
    '100.64.0.0', '100.127.255.255',
    '127.0.0.1', '127.255.255.255',
    '169.254.0.0', '169.254.255.255',
    '172.16.0.0', '172.31.255.255',
    '192.0.0.0', '192.0.0.255',
    '192.0.2.0', '192.0.2.255',
    '192.31.196.0', '192.31.196.255',
    '192.52.193.0', '192.52.193.255',
    '192.88.99.0', '192.88.99.255',
    '192.168.0.0', '192.168.255.255',
    '192.175.48.0', '192.175.48.255',
    '198.18.0.0', '198.19.255.255',
    '198.51.100.0', '198.51.100.255',
    '203.0.113.0', '203.0.113.255',
    '224.0.0.0', '239.255.255.255',
    '240.0.0.0', '255.255.255.255'
  ];

  for (const address of blocked) {
    const result = await resolve([address]);
    assert.equal(result.ok, false, address);
    assert.equal(result.code, 'DNS_ADDRESS_REJECTED', address);
    assert.deepEqual(result.addresses, [], address);
  }
});

test('a mixed public and special-purpose DNS answer rejects the whole set', async () => {
  const result = await resolve(['8.8.8.8', '10.20.30.40']);
  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('IPv6 DNS answers are rejected even when paired with public IPv4', async () => {
  const result = await resolve(['1.1.1.1', '2606:4700:4700::1111']);
  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('duplicate public DNS answers are deduplicated without changing eligibility', async () => {
  const result = await resolve(['8.8.8.8', '1.1.1.1', '8.8.8.8']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.addresses, [
    { address: '8.8.8.8', family: 4 },
    { address: '1.1.1.1', family: 4 }
  ]);
});

test('online host preflight rejects literal non-public and non-IPv4 destinations', () => {
  for (const host of [
    '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1',
    '169.254.1.1', '100.64.0.1', '224.0.0.1', '240.0.0.1',
    '::1', '[::1]', 'metadata.google.internal', 'localhost'
  ]) {
    assert.equal(isPublicOnlineHost(host), false, host);
  }

  for (const host of ['1.1.1.1', '8.8.8.8', 'inference.example.com']) {
    assert.equal(isPublicOnlineHost(host), true, host);
  }
});
