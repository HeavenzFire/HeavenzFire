import test from 'node:test';
import assert from 'node:assert/strict';
import { handleOwnedDispatch } from './owned-dispatch-worker.mjs';
const token = 'test-token';
const env = { EDGE_BEARER_TOKEN: token, ZDH_RELAY_URL: 'https://relay.invalid/v1/dispatch', ZDH_RELAY_HMAC_SECRET: 'test-only-secret' };
const req = (path, method = 'GET', headers = {}, body) => new Request('https://edge.invalid' + path, { method, headers, body });

test('health is public and minimal', async () => {
  const r = await handleOwnedDispatch(req('/health'), {});
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: 'ok' });
});
test('dispatch requires bearer authentication', async () => {
  const r = await handleOwnedDispatch(req('/v1/dispatch', 'POST', { 'content-type': 'application/json' }, '{}'), env);
  assert.equal(r.status, 401);
});
test('dispatch rejects shell operations and malformed source SHA', async () => {
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const bodies = [
    { operation: 'shell', sourceSha: 'a'.repeat(40), idempotencyKey: 'request-1234' },
    { operation: 'inference', sourceSha: 'bad', idempotencyKey: 'request-1234' },
  ];
  for (const body of bodies) assert.equal((await handleOwnedDispatch(req('/v1/dispatch', 'POST', headers, JSON.stringify(body)), env)).status, 400);
});
test('missing relay configuration fails closed', async () => {
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const body = JSON.stringify({ operation: 'inference', sourceSha: 'a'.repeat(40), idempotencyKey: 'request-1234' });
  const r = await handleOwnedDispatch(req('/v1/dispatch', 'POST', headers, body), { EDGE_BEARER_TOKEN: token });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).accepted, false);
});
test('arbitrary paths and methods never dispatch', async () => {
  assert.equal((await handleOwnedDispatch(req('/admin/exec', 'POST'), env)).status, 404);
  assert.equal((await handleOwnedDispatch(req('/v1/dispatch', 'GET'), env)).status, 404);
});
