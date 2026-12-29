'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePublicOnlineEndpoint } = require('./swarm-advance.cjs');

const provider = {
  id: 'pinned-dns-contract',
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

function lookup(resolution, hostname, options) {
  return new Promise((resolve, reject) => {
    const callback = (error, address, family) => {
      if (error) reject(error);
      else resolve({ address, family });
    };
    if (options === undefined) resolution.lookup(hostname, callback);
    else resolution.lookup(hostname, options, callback);
  });
}

test('pinned lookup supports Node callback overload and normalizes DNS hostname case and trailing dot', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }]
  });

  assert.deepEqual(
    await lookup(resolution, 'INFERENCE.EXAMPLE.COM.'),
    { address: '8.8.8.8', family: 4 }
  );
});

test('pinned lookup returns the complete immutable address set for all:true', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '1.1.1.1', family: 4 }
    ]
  });

  const result = await lookup(resolution, 'inference.example.com', { all: true });
  assert.deepEqual(result, {
    address: [
      { address: '8.8.8.8', family: 4 },
      { address: '1.1.1.1', family: 4 }
    ],
    family: undefined
  });
  assert.equal(Object.isFrozen(result.address), true);
});

test('pinned lookup rejects hostname changes through both callback overloads', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }]
  });

  await assert.rejects(
    lookup(resolution, 'attacker.example.com'),
    error => error && error.code === 'ENOTFOUND'
  );
  await assert.rejects(
    lookup(resolution, 'attacker.example.com', { all: true }),
    error => error && error.code === 'ENOTFOUND'
  );
});
