'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { resolvePublicOnlineEndpoint, dispatchPinnedHttpsRequest } = require('./swarm-advance.cjs');

test('pinned HTTPS rejects duplicate raw response framing headers before consuming bytes', async () => {
  const provider = { mode:'online', endpoint:'https://inference.example.com/v1' };
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  for (const scenario of [
    { rawHeaders:['Content-Length','2','content-length','2'], headers:{'content-length':'2'} },
    { rawHeaders:['Content-Length','2','Content-Length','3'], headers:{'content-length':'2'} },
    { rawHeaders:['Transfer-Encoding','chunked','transfer-encoding','chunked'], headers:{'transfer-encoding':'chunked'} }
  ]) {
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
          response.complete = false;
          response.rawHeaders = scenario.rawHeaders;
          response.headers = scenario.headers;
          response.destroy = () => { responseDestroyed = true; };
          callback(response);
        });
        return request;
      }
    };
    const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient });
    assert.deepEqual(result, {
      ok:false, code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID', statusCode:200
    });
    assert.equal(response.listenerCount('data'), 0);
    assert.equal(responseDestroyed, true);
    assert.equal(requestDestroyed, true);
  }
});
