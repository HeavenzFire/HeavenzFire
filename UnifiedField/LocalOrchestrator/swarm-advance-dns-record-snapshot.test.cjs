'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePublicOnlineEndpoint } = require('./swarm-advance.cjs');

const provider = {
  id: 'dns-record-snapshot',
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

test('DNS lookup records reject changing address accessors without invoking them', async () => {
  let addressReads = 0;
  let familyReads = 0;
  const record = {};
  Object.defineProperties(record, {
    address: {
      enumerable: true,
      get() {
        addressReads += 1;
        return addressReads === 1 ? '8.8.8.8' : '127.0.0.1';
      }
    },
    family: {
      enumerable: true,
      get() {
        familyReads += 1;
        return 4;
      }
    }
  });

  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [record]
  });

  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
  assert.equal(addressReads, 0);
  assert.equal(familyReads, 0);
});

test('DNS lookup records reject inherited address and family values', async () => {
  const record = Object.create({
    address: '8.8.8.8',
    family: 4
  });

  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [record]
  });

  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('DNS lookup records accept stable own data properties and pin the exact snapshot', async () => {
  const record = {};
  Object.defineProperties(record, {
    address: { value: '8.8.8.8', enumerable: true },
    family: { value: 4, enumerable: true }
  });

  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [record]
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.addresses, [{ address: '8.8.8.8', family: 4 }]);
  assert.equal(Object.isFrozen(result.addresses), true);
  assert.equal(Object.isFrozen(result.addresses[0]), true);
});

test('one malformed DNS record rejects the complete answer without partial pinning', async () => {
  const valid = { address: '8.8.8.8', family: 4 };
  const malformed = {};
  Object.defineProperty(malformed, 'address', {
    enumerable: true,
    get() {
      return '10.0.0.1';
    }
  });
  Object.defineProperty(malformed, 'family', {
    value: 4,
    enumerable: true
  });

  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [valid, malformed]
  });

  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('DNS lookup rejects hostile record-array reflection without leaking exceptions', async () => {
  const revoked = Proxy.revocable([{ address: '8.8.8.8', family: 4 }], {});
  revoked.revoke();
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => revoked.proxy
  });
  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('DNS lookup rejects hostile record-array ownKeys traps before inspecting records', async () => {
  const records = new Proxy([{ address: '8.8.8.8', family: 4 }], {
    ownKeys() { throw new Error('hostile DNS answer collection'); }
  });
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => records
  });
  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
});

test('DNS lookup rejects accessor-backed record-array slots without invoking them', async () => {
  let reads = 0;
  const records = [];
  Object.defineProperty(records, '0', {
    enumerable: true,
    get() { reads += 1; return { address: '8.8.8.8', family: 4 }; }
  });
  records.length = 1;
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => records
  });
  assert.deepEqual(result, {
    ok: false,
    code: 'DNS_ADDRESS_REJECTED',
    addresses: []
  });
  assert.equal(reads, 0);
});
