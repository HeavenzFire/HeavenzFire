'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTask } = require('./browser-task-runner.cjs');

test('rejects query strings, wildcard hosts, and unlisted initial hosts before launching a browser', () => {
  const base = {
    id: 'validate-1',
    url: 'http://127.0.0.1:18896/fixture',
    allowedOrigins: ['http://127.0.0.1:18896'],
    actions: [],
    assertions: []
  };

  assert.throws(
    () => validateTask({ ...base, url: base.url + '?token=secret' }),
    /without credentials, query strings, or fragments/
  );
  assert.throws(
    () => validateTask({ ...base, allowedOrigins: ['*'] }),
    /allowedOrigins entries/
  );
  assert.throws(
    () => validateTask({
      ...base,
      url: 'http://a..b/fixture',
      allowedOrigins: ['http://a..b']
    }),
    /valid hostnames/
  );
  assert.throws(
    () => validateTask({
      ...base,
      url: 'http://-bad.example/fixture',
      allowedOrigins: ['http://-bad.example']
    }),
    /valid hostnames/
  );
  assert.throws(
    () => validateTask({ ...base, allowedOrigins: ['http://localhost:18896'] }),
    /initial URL origin/
  );
});

test('accepts an optional terminal DNS root dot without weakening hostname validation', () => {
  const task = {
    id: 'absolute-dns-name',
    url: 'http://example.com./fixture',
    allowedOrigins: ['http://example.com.'],
    actions: [],
    assertions: []
  };
  assert.equal(validateTask(task).url.hostname, 'example.com.');
  assert.throws(() => validateTask({
    ...task,
    url: 'http://a..b/fixture',
    allowedOrigins: ['http://a..b']
  }), /valid hostnames/);
});
