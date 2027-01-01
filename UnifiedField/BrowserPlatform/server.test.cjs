'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseOrigin, isPrivateAddress, validateTarget, assertPublicDns, sameHostFamily, isHttpsRedirectDowngrade } = require('./security.cjs');
const { perform } = require('./server.cjs');

test('accepts exact canonical HTTP and HTTPS origins', () => {
  assert.equal(parseOrigin('https://example.com'), 'https://example.com');
  assert.equal(parseOrigin('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
});

test('rejects origins containing paths, credentials, queries, fragments, or non-web schemes', () => {
  for (const value of ['https://example.com/path', 'https://u:p@example.com', 'https://example.com?x=1', 'https://example.com#x', 'file:///tmp/a', 'HTTPS://example.com']) {
    assert.throws(() => parseOrigin(value));
  }
});

test('identifies private and reserved address ranges', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:ac10:0001', '2001:db8::1', '192.0.2.1']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('enforces exact session origin allowlists and HTTP(S)', () => {
  const allowed = new Set(['https://example.com']);
  assert.equal(validateTarget('https://example.com/a', allowed, 'local').pathname, '/a');
  assert.throws(() => validateTarget('https://evil.example/', allowed, 'local'), /allowlist/);
  assert.throws(() => validateTarget('javascript:alert(1)', allowed, 'local'));
  assert.throws(() => validateTarget('https://user:pass@example.com/', allowed, 'local'));
});

test('online mode explicitly rejects localhost', () => {
  assert.throws(() => validateTarget('http://localhost:3000/', new Set(['http://localhost:3000']), 'online'), /localhost/);
});

test('online DNS guard rejects private and mapped-address literals', async () => {
  await assert.rejects(assertPublicDns('127.0.0.1'), /private or reserved/);
  await assert.rejects(assertPublicDns('169.254.169.254'), /private or reserved/);
  await assert.rejects(assertPublicDns('::ffff:7f00:1'), /private or reserved/);
  await assert.doesNotReject(assertPublicDns('8.8.8.8'));
});


test('redirect policy blocks HTTPS downgrade and host-family changes', () => {
  assert.equal(isHttpsRedirectDowngrade('https://example.com/a', 'http://example.com/a'), true);
  assert.equal(isHttpsRedirectDowngrade('http://example.com/a', 'https://example.com/a'), false);
  assert.equal(isHttpsRedirectDowngrade('https://example.com/a', 'https://example.com/b'), false);
  assert.equal(sameHostFamily('https://example.com/a', 'https://example.com/b'), true);
  assert.equal(sameHostFamily('https://example.com/a', 'https://sub.example.com/b'), false);
  assert.equal(sameHostFamily('https://example.com/a', 'https://attacker.test/b'), false);
});

test('browser action throttle rejects a second action inside 1500ms', async () => {
  const session = { page: {}, lastActionAt: Date.now() };
  await assert.rejects(
    perform(session, { type: 'snapshot' }),
    error => error.code === 'browser_action_throttled' &&
      error.status === 429 && error.retryAfterMs > 0 && error.retryAfterMs <= 1500
  );
});
