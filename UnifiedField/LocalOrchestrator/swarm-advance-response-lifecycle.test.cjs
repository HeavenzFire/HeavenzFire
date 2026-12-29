'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { resolvePublicOnlineEndpoint, dispatchPinnedHttpsRequest } = require('./swarm-advance.cjs');

const provider = { mode:'online', endpoint:'https://inference.example.com/v1' };

async function runResponse(makeResponse) {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let requestDestroyed = false;
  const httpsClient = {
    request(options, callback) {
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.destroy = () => { requestDestroyed = true; };
      request.end = () => {
        const response = makeResponse();
        response.destroy = () => { response.destroyed = true; };
        callback(response);
        queueMicrotask(() => {
          response.emit('data', Buffer.from('ok'));
          response.emit('end');
        });
      };
      return request;
    }
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient });
  return { result, requestDestroyed };
}

test('pinned HTTPS contains a throwing completion getter at the asynchronous end boundary', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  Object.defineProperty(response, 'complete', {
    get() { throw new Error('hostile completion getter'); }
  });
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID' });
  assert.equal(response.destroyed, true);
  assert.equal(requestDestroyed, true);
});

test('pinned HTTPS uses the initial status and header snapshots throughout response events', async () => {
  const response = new EventEmitter();
  let statusReads = 0;
  let headerReads = 0;
  Object.defineProperty(response, 'statusCode', {
    get() {
      statusReads++;
      if (statusReads > 1) throw new Error('status changed after validation');
      return 200;
    }
  });
  Object.defineProperty(response, 'headers', {
    get() {
      headerReads++;
      if (headerReads > 1) throw new Error('headers changed after validation');
      return {};
    }
  });
  response.complete = true;
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.equal(result.ok, true);
  assert.equal(result.code, 'PINNED_HTTPS_RESPONSE_RECEIVED');
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.headers, {});
  assert.equal(result.body, 'ok');
  assert.equal(statusReads, 1);
  assert.equal(headerReads, 1);
  assert.equal(requestDestroyed, false);
});
