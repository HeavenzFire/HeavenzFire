'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePublicOnlineEndpoint } = require('./swarm-advance.cjs');

const provider = {
  id: 'dns-failure-test',
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

test('DNS lookup is constrained to the endpoint hostname with complete verbatim answers', async () => {
  let call;
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async (...args) => {
      call = args;
      return [{ address: '1.1.1.1', family: 4 }];
    }
  });

  assert.deepEqual(call, ['inference.example.com', { all: true, verbatim: true }]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.addresses, [{ address: '1.1.1.1', family: 4 }]);
});

test('DNS resolver failures fail closed without exposing partial addresses', async () => {
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => { throw Object.assign(new Error('resolver detail'), { code: 'EAI_AGAIN' }); }
  });

  assert.deepEqual(result, { ok: false, code: 'DNS_RESOLUTION_FAILED', addresses: [] });
});

test('empty and non-array DNS answers fail closed', async () => {
  for (const answer of [[], null, undefined]) {
    const result = await resolvePublicOnlineEndpoint(provider, { lookup: async () => answer });
    assert.deepEqual(result, { ok: false, code: 'DNS_EMPTY_ANSWER', addresses: [] });
  }
  const malformed = await resolvePublicOnlineEndpoint(provider, { lookup: async () => ({ address: '1.1.1.1', family: 4 }) });
  assert.deepEqual(malformed, { ok: false, code: 'DNS_ADDRESS_REJECTED', addresses: [] });
});

test('malformed DNS records and inconsistent address families fail closed', async () => {
  const invalidAnswers = [
    [null],
    [{}],
    [{ address: 1, family: 4 }],
    [{ address: '1.1.1.1', family: 6 }],
    [{ address: 'not-an-ip', family: 4 }],
    [{ address: '1.1.1.1', family: 4 }, { address: '10.0.0.1', family: 4 }]
  ];

  for (const answer of invalidAnswers) {
    const result = await resolvePublicOnlineEndpoint(provider, {
      lookup: async () => answer
    });
    assert.deepEqual(result, { ok: false, code: 'DNS_ADDRESS_REJECTED', addresses: [] });
  }
});

test('DNS failures never return a partially accepted public address set', async () => {
  const result = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 }
    ]
  });

  assert.deepEqual(result, { ok: false, code: 'DNS_ADDRESS_REJECTED', addresses: [] });
});
