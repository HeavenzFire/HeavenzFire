'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isLoopbackHost, assertLoopbackUrl, strictLocalOnly } = require('./strict-local-policy.cjs');

test('loopback classifier accepts only literal loopback and localhost names', () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('127.20.0.8'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('[::1]'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('model.example.com'), false);
  assert.equal(isLoopbackHost('127.0.0.1.attacker.example'), false);
  assert.equal(isLoopbackHost('192.168.1.10'), false);
});

test('strict local policy accepts local endpoints and rejects remote and DNS-rebinding names', () => {
  assert.equal(assertLoopbackUrl('http://127.0.0.1:11434/api/tags').hostname, '127.0.0.1');
  assert.throws(() => assertLoopbackUrl('https://model.example.com/v1'), /must_be_loopback/);
  assert.throws(() => assertLoopbackUrl('http://127.0.0.1.attacker.example/'), /must_be_loopback/);
  assert.throws(() => assertLoopbackUrl('http://user:secret@127.0.0.1:11434/'), /credentials_or_fragment_denied/);
  assert.throws(() => assertLoopbackUrl('http://127.0.0.1:11434/#fragment'), /credentials_or_fragment_denied/);
  assert.equal(strictLocalOnly({ HF_EGRESS_STRICT_LOCAL_ONLY: 'true' }), true);
  assert.equal(strictLocalOnly({ HF_EGRESS_STRICT_LOCAL_ONLY: 'false' }), false);
});
