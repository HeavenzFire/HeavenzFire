'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isLoopback, validateLoopbackUrl, runHealthChecks } = require('./desktop-connection.cjs');

test('accepts IPv4 and IPv6 loopback only', () => {
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('127.44.2.9'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('localhost'), false);
  assert.equal(isLoopback('::'), false);
  assert.equal(isLoopback('192.168.1.5'), false);
  assert.equal(isLoopback('example.com'), false);
});

test('rejects non-loopback URLs and embedded credentials', () => {
  assert.throws(() => validateLoopbackUrl('http://example.com/health'), /probe_url_must_be_http_loopback/);
  assert.throws(() => validateLoopbackUrl('http://192.168.1.2/health'), /probe_url_must_be_http_loopback/);
  assert.throws(() => validateLoopbackUrl('http://user:pass@127.0.0.1/health'), /probe_url_must_not_contain_credentials/);
});

test('accepts local HTTP URLs', () => {
  assert.equal(validateLoopbackUrl('http://127.0.0.1:8765/').pathname, '/');
  assert.equal(validateLoopbackUrl('https://[::1]:443/health').hostname, '[::1]');
});

test('adds poller only when an explicit health URL is configured', async () => {
  const report = await runHealthChecks({});
  assert.deepEqual(report.results.map((x) => x.name), ['unifiedfield', 'peerlink', 'orchestrator', 'ollama']);
  assert.equal(report.protocol, 'heavenzfire.desktop-health.v1');
});

test('rejects non-loopback optional endpoints without making a network request', async () => {
  const report = await runHealthChecks({ HF_POLLER_URL: 'http://10.0.0.4:8080/health' });
  assert.equal(report.results.find((x) => x.name === 'poller').status, 'CONFIG_ERROR');
});
