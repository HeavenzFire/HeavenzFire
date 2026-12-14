import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnvelope, validateEnvelope } from '../src/protocol.mjs';
import { redactObject, redactText, assertSafeEndpoint } from '../src/redaction.mjs';
import { PersonaCoordinator } from '../src/persona-coordinator.mjs';

test('protocol validates envelope and rejects unknown type', () => {
  const msg = makeEnvelope({
    id: '12345678-1234', type: 'HELLO', source: 'sidepanel',
    target: 'service-worker', sessionId: 'session-1'
  });
  assert.equal(validateEnvelope(msg).ok, true);
  assert.equal(validateEnvelope({ ...msg, type: 'EXECUTE_ARBITRARY_CODE' }).code, 'UNKNOWN_TYPE');
});

test('protocol rejects oversized message', () => {
  const msg = makeEnvelope({
    id: '12345678-1234', type: 'CHAT_SEND', source: 'sidepanel',
    target: 'service-worker', sessionId: 'session-1', payload: { text: 'x'.repeat(2000) }
  });
  assert.equal(validateEnvelope(msg, { maxBytes: 1000 }).code, 'PAYLOAD_TOO_LARGE');
});

test('redaction removes credentials recursively, from query strings and user literals', () => {
  const safe = redactObject({
    Authorization: 'Bearer abcdefghijklmnop',
    message: 'token=secretvalue sk-12345678901234567890 private-runtime-key'
  }, ['private-runtime-key']);
  assert.equal(safe.Authorization, '[REDACTED]');
  assert.doesNotMatch(safe.message, /secretvalue|sk-12345678901234567890|private-runtime-key/);
  assert.equal(redactText('Bearer runtime-token-123', ['runtime-token-123']), 'Bearer [REDACTED]');
});

test('remote endpoint must be HTTPS and contain no embedded credentials', () => {
  assert.equal(assertSafeEndpoint('http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.throws(() => assertSafeEndpoint('http://api.example.test/v1'), /HTTPS/);
  assert.throws(() => assertSafeEndpoint('https://user:pass@example.test/v1'), /CREDENTIALS/);
  assert.throws(() => assertSafeEndpoint('https://example.test/v1?api_key=secret'), /SECRET_QUERY/);
});

test('persona leases are exclusive and conflicts abstain absent evidence', () => {
  const coordinator = new PersonaCoordinator();
  const first = coordinator.acquire({ persona: 'sophia', taskHash: 'sha256:a' });
  assert.equal(first.granted, true);
  assert.equal(coordinator.acquire({ persona: 'lucifer', taskHash: 'sha256:b' }).code, 'TURN_ALREADY_LEASED');
  assert.equal(coordinator.resolveConflict({}).decision, 'ABSTAIN');
  assert.equal(coordinator.release({ persona: 'sophia', sequence: first.lease.sequence }).released, true);
});
