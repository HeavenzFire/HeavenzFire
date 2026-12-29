'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { resolvePublicOnlineEndpoint, dispatchPinnedHttpsRequest } = require('./swarm-advance.cjs');

test('pinned HTTPS dispatch rejects bytes on HEAD, 204, and 304 responses', async () => {
  const provider = { mode:'online', endpoint:'https://inference.example.com/v1' };
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  for (const scenario of [
    { method:'HEAD', statusCode:200 },
    { method:'GET', statusCode:204 },
    { method:'GET', statusCode:304 }
  ]) {
    let requestDestroyed = false;
    let responseDestroyed = false;
    const httpsClient = {
      request(options, callback) {
        const request = new EventEmitter();
        request.setTimeout = () => {};
        request.write = () => {};
        request.destroy = () => { requestDestroyed = true; };
        request.end = () => {
          const response = new EventEmitter();
          response.statusCode = scenario.statusCode;
          response.complete = false;
          response.headers = {};
          response.destroy = () => { responseDestroyed = true; };
          callback(response);
          queueMicrotask(() => response.emit('data', Buffer.from('unexpected')));
        };
        return request;
      }
    };
    const result = await dispatchPinnedHttpsRequest(provider, resolution, {
      method:scenario.method, httpsClient
    });
    assert.deepEqual(result, {
      ok:false,
      code:'PINNED_HTTPS_UNEXPECTED_RESPONSE_BODY',
      statusCode:scenario.statusCode
    });
    assert.equal(responseDestroyed, true);
    assert.equal(requestDestroyed, true);
  }
});
