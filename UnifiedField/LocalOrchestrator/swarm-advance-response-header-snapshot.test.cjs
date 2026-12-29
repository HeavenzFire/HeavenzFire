'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  resolvePublicOnlineEndpoint,
  dispatchPinnedHttpsRequest
} = require('./swarm-advance.cjs');

const provider = {
  mode: 'online',
  endpoint: 'https://inference.example.com/v1'
};

async function verifiedResolution() {
  return resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address: '8.8.8.8', family: 4 }]
  });
}

async function dispatchWithHeaders(headers, mutateAfterSnapshot) {
  const resolution = await verifiedResolution();
  let requestDestroyed = false;
  let responseDestroyed = false;
  let response;
  const httpsClient = {
    request(options, callback) {
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.destroy = () => { requestDestroyed = true; };
      request.end = () => queueMicrotask(() => {
        response = new EventEmitter();
        response.statusCode = 200;
        response.complete = true;
        response.rawHeaders = ['Content-Length', '2'];
        response.headers = headers;
        response.destroy = () => { responseDestroyed = true; };
        callback(response);
        if (mutateAfterSnapshot) mutateAfterSnapshot();
        response.emit('data', Buffer.from('ok'));
        response.emit('end');
      });
      return request;
    }
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient });
  return { result, response, requestDestroyed, responseDestroyed };
}

test('pinned HTTPS rejects normalized response headers with accessor-backed fields without invoking them', async () => {
  let reads = 0;
  const headers = Object.create(null);
  Object.defineProperty(headers, 'content-length', {
    enumerable: true,
    get() { reads++; return '2'; }
  });
  const { result, requestDestroyed, responseDestroyed } = await dispatchWithHeaders(headers);
  assert.deepEqual(result, { ok: false, code: 'PINNED_HTTPS_RESPONSE_INVALID' });
  assert.equal(reads, 0);
  assert.equal(requestDestroyed, true);
  assert.equal(responseDestroyed, true);
});

test('pinned HTTPS rejects normalized response header proxies that throw during snapshot', async () => {
  const headers = new Proxy(Object.create(null), {
    ownKeys() { throw new Error('hostile response header ownKeys'); }
  });
  const { result, requestDestroyed, responseDestroyed } = await dispatchWithHeaders(headers);
  assert.deepEqual(result, { ok: false, code: 'PINNED_HTTPS_RESPONSE_INVALID' });
  assert.equal(requestDestroyed, true);
  assert.equal(responseDestroyed, true);
});

test('pinned HTTPS returns an immutable snapshot of normalized response headers and array values', async () => {
  const headers = Object.assign(Object.create(null), {
    'content-length': '2',
    'x-origin': 'before',
    'set-cookie': ['session=one', 'theme=dark']
  });
  const { result } = await dispatchWithHeaders(headers, () => {
    headers['x-origin'] = 'after';
    headers['set-cookie'][0] = 'session=changed';
  });
  assert.equal(result.ok, true);
  assert.equal(result.headers['x-origin'], 'before');
  assert.deepEqual(result.headers['set-cookie'], ['session=one', 'theme=dark']);
  assert.equal(Object.getPrototypeOf(result.headers), null);
  assert.equal(Object.isFrozen(result.headers), true);
  assert.equal(Object.isFrozen(result.headers['set-cookie']), true);
  assert.equal(headers['x-origin'], 'before');
});
