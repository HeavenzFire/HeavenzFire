'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { VERSION, canonicalPayload, evaluate, sign } = require('../../src/core/peer-handshake.js');

const keys = crypto.generateKeyPairSync('ed25519');
const base = {
  version: VERSION,
  handshakeId: 'hs-test-001',
  commitSha: 'a'.repeat(64),
  dispatchHash: 'b'.repeat(64),
  peerId: 'peer-alpha',
  capabilities: ['inference', 'tool-call'],
  quotaUsed: 0.42,
  decision: 'accept',
  timestamp: '2026-12-29T10:00:00.000Z'
};

function signed(overrides = {}) {
  const value = { ...base, ...overrides };
  value.signature = sign(value, keys.privateKey);
  return value;
}

test('canonical payload is stable and excludes signature', () => {
  const value = signed();
  const first = canonicalPayload(value).toString('utf8');
  value.signature = 'different';
  assert.equal(canonicalPayload(value).toString('utf8'), first);
  assert.match(first, /^\{"version":"PeerHandshake v1"/);
});

test('accepts a valid signed handshake below quota threshold', () => {
  const result = evaluate(signed(), { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 0);
  assert.equal(result.decision, 'accept');
});

test('holds at quota 0.74 and above', () => {
  for (const quotaUsed of [0.74, 0.9, 1]) {
    const result = evaluate(signed({ quotaUsed }), { publicKey: keys.publicKey });
    assert.equal(result.exitCode, 1);
    assert.equal(result.decision, 'hold');
  }
});

test('holds when capabilities are empty', () => {
  const result = evaluate(signed({ capabilities: [] }), { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 1);
  assert.match(result.reason, /capabilities empty/);
});

test('holds when signature is invalid', () => {
  const value = signed();
  value.signature = Buffer.alloc(64).toString('base64');
  const result = evaluate(value, { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 1);
  assert.equal(result.signatureValid, false);
});

test('holds when peer decision is hold', () => {
  const result = evaluate(signed({ decision: 'hold' }), { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 1);
});

test('invalid schema returns exit code 2', () => {
  const result = evaluate(signed({ quotaUsed: Number.NaN }), { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 2);
  assert.equal(result.decision, 'invalid');
});

test('rejects a signature after canonical field tampering', () => {
  const value = signed();
  value.peerId = 'peer-tampered';
  const result = evaluate(value, { publicKey: keys.publicKey });
  assert.equal(result.exitCode, 1);
  assert.equal(result.signatureValid, false);
});
