const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedUrl, normalizeOrigins } = require('./egress-policy.cjs');

test('allows only configured loopback HTTP services', () => {
  for (const port of [8765, 18797, 18990, 11434]) assert.equal(isAllowedUrl(`http://127.0.0.1:${port}/health`), true);
  assert.equal(isAllowedUrl('http://127.0.0.1:9999/'), false);
  assert.equal(isAllowedUrl('http://192.168.1.10:8765/'), false);
});

test('denies public, non-HTTP loopback, and credential-bearing URLs by default', () => {
  assert.equal(isAllowedUrl('https://example.com/'), false);
  assert.equal(isAllowedUrl('http://example.com/'), false);
  assert.equal(isAllowedUrl('https://user:pass@example.com/'), false);
  assert.equal(isAllowedUrl('https://127.0.0.1:8765/'), false);
});

test('permits only explicitly allowlisted HTTPS origins', () => {
  const options = { allowedHttpsOrigins: ['https://models.example.org'] };
  assert.equal(isAllowedUrl('https://models.example.org/v1/models', options), true);
  assert.equal(isAllowedUrl('https://other.example.org/', options), false);
  assert.equal(isAllowedUrl('http://models.example.org/', options), false);
});

test('rejects non-origin allowlist entries', () => {
  assert.throws(() => normalizeOrigins(['https://example.org/private']), /bare origins/);
  assert.throws(() => normalizeOrigins(['http://example.org']), /bare origins/);
});
