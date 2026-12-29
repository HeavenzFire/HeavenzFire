'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { resolvePublicOnlineEndpoint, dispatchPinnedHttpsRequest } = require('./swarm-advance.cjs');

const provider = { mode:'online', endpoint:'https://inference.example.com/v1' };

async function runResponse(makeResponse, signal) {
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
  const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient, signal });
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
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID', statusCode:200 });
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
  assert.deepEqual({...result.headers}, {});
  assert.equal(Object.getPrototypeOf(result.headers), null);
  assert.equal(result.body, 'ok');
  assert.equal(statusReads, 1);
  assert.equal(headerReads, 1);
  assert.equal(requestDestroyed, false);
});


test('pinned HTTPS fails closed when a response chunk cannot be converted to bytes', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let responseDestroyed = false;
  let requestDestroyed = false;
  const httpsClient = {
    request(options, callback) {
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.destroy = () => { requestDestroyed = true; };
      request.end = () => {
        response.destroy = () => { responseDestroyed = true; };
        callback(response);
        queueMicrotask(() => {
          const hostileChunk = { [Symbol.toPrimitive]() { throw new Error('hostile chunk conversion'); } };
          assert.doesNotThrow(() => response.emit('data', hostileChunk));
        });
      };
      return request;
    }
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient });
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID', statusCode:200 });
  assert.equal(responseDestroyed, true);
  assert.equal(requestDestroyed, true);
});


test('pinned HTTPS completes when abort-listener cleanup throws', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  const signal = {
    aborted:false,
    addEventListener() {},
    removeEventListener() { throw new Error('hostile abort cleanup'); }
  };
  const { result, requestDestroyed } = await runResponse(() => response, signal);
  assert.equal(result.ok, true);
  assert.equal(result.code, 'PINNED_HTTPS_RESPONSE_RECEIVED');
  assert.equal(result.body, 'ok');
  assert.equal(requestDestroyed, false);
});

test('pinned HTTPS normalizes abort-listener registration failures', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let requestCalls = 0;
  const signal = {
    aborted:false,
    addEventListener() { throw new Error('hostile abort registration'); },
    removeEventListener() {}
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, {
    signal,
    httpsClient: { request() { requestCalls++; throw new Error('must not dispatch'); } }
  });
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' });
  assert.equal(requestCalls, 0);
});

test('pinned HTTPS normalizes throwing abort-signal state accessors without dispatch', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let requestCalls = 0;
  const signal = {
    get aborted() { throw new Error('hostile aborted getter'); },
    addEventListener() {},
    removeEventListener() {}
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, {
    signal,
    httpsClient: { request() { requestCalls++; throw new Error('must not dispatch'); } }
  });
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' });
  assert.equal(requestCalls, 0);
});

test('pinned HTTPS snapshots abort-listener methods and normalizes throwing method getters', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let requestCalls = 0;
  const signal = {
    aborted:false,
    get addEventListener() { throw new Error('hostile registration getter'); },
    removeEventListener() {}
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, {
    signal,
    httpsClient: { request() { requestCalls++; throw new Error('must not dispatch'); } }
  });
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID' });
  assert.equal(requestCalls, 0);
});


test('pinned HTTPS abort teardown contains hostile destroy hooks and attempts both transports', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let abortHandler;
  let requestDestroyCalls = 0;
  let responseCallback;
  const signal = {
    aborted:false,
    addEventListener(name, handler) { if (name === 'abort') abortHandler = handler; },
    removeEventListener() {}
  };
  const httpsClient = {
    request(options, callback) {
      responseCallback = callback;
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.end = () => {
        const response = new EventEmitter();
        response.statusCode = 200;
        response.headers = {};
        Object.defineProperty(response, 'destroy', {
          get() { throw new Error('hostile response destroy getter'); }
        });
        responseCallback(response);
      };
      request.destroy = () => {
        requestDestroyCalls++;
        throw new Error('hostile request destroy method');
      };
      return request;
    }
  };
  const pending = dispatchPinnedHttpsRequest(provider, resolution, { httpsClient, signal });
  assert.equal(typeof abortHandler, 'function');
  assert.doesNotThrow(() => abortHandler());
  const result = await pending;
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_ABORTED' });
  assert.equal(requestDestroyCalls, 1);
});


test('pinned HTTPS contains hostile destroy hooks when abort fires during request construction', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let abortHandler;
  let requestDestroyCalls = 0;
  let writes = 0;
  let ends = 0;
  const signal = {
    aborted:false,
    addEventListener(name, handler) { if (name === 'abort') abortHandler = handler; },
    removeEventListener() {}
  };
  const httpsClient = {
    request() {
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => { writes++; };
      request.end = () => { ends++; };
      request.destroy = () => {
        requestDestroyCalls++;
        throw new Error('hostile synchronous request destroy');
      };
      abortHandler();
      return request;
    }
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, {
    httpsClient, signal, body:'must-not-be-written'
  });
  assert.deepEqual(result, { ok:false, code:'PINNED_HTTPS_ABORTED' });
  assert.equal(requestDestroyCalls, 1);
  assert.equal(writes, 0);
  assert.equal(ends, 0);
});


test('pinned HTTPS destroys a late response without attaching handlers after abort', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  let abortHandler;
  let responseCallback;
  let responseDestroyCalls = 0;
  let responseListenerCalls = 0;
  const signal = {
    aborted:false,
    addEventListener(name, handler) { if (name === 'abort') abortHandler = handler; },
    removeEventListener() {}
  };
  const httpsClient = {
    request(options, callback) {
      responseCallback = callback;
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.end = () => {};
      request.destroy = () => {};
      return request;
    }
  };
  const pending = dispatchPinnedHttpsRequest(provider, resolution, { httpsClient, signal });
  assert.equal(typeof responseCallback, 'function');
  assert.equal(typeof abortHandler, 'function');
  abortHandler();
  assert.deepEqual(await pending, { ok:false, code:'PINNED_HTTPS_ABORTED' });
  const lateResponse = {
    statusCode:200,
    headers:{},
    destroy() { responseDestroyCalls++; },
    on() { responseListenerCalls++; return this; }
  };
  assert.doesNotThrow(() => responseCallback(lateResponse));
  assert.equal(responseDestroyCalls, 1);
  assert.equal(responseListenerCalls, 0);
});


test('pinned HTTPS settles and tears down when response listener registration throws', async () => {
  const resolution = await resolvePublicOnlineEndpoint(provider, {
    lookup: async () => [{ address:'8.8.8.8', family:4 }]
  });
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  let responseDestroyCalls = 0;
  let requestDestroyCalls = 0;
  response.destroy = () => { responseDestroyCalls++; };
  response.on = function(name, handler) {
    if (name === 'data') throw new Error('hostile listener registration');
    return EventEmitter.prototype.on.call(this, name, handler);
  };
  const httpsClient = {
    request(options, callback) {
      const request = new EventEmitter();
      request.setTimeout = () => {};
      request.write = () => {};
      request.end = () => callback(response);
      request.destroy = () => { requestDestroyCalls++; };
      return request;
    }
  };
  const result = await dispatchPinnedHttpsRequest(provider, resolution, { httpsClient });
  assert.deepEqual(result, {
    ok:false, code:'PINNED_HTTPS_RESPONSE_INVALID', statusCode:200
  });
  assert.equal(responseDestroyCalls, 1);
  assert.equal(requestDestroyCalls, 1);
});


test('pinned HTTPS rejects hostile raw response-header array reflection', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  response.rawHeaders = new Proxy(['content-length', '2'], {
    ownKeys() { throw new Error('hostile raw header ownKeys'); }
  });
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.deepEqual(result, {
    ok:false, code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID', statusCode:200
  });
  assert.equal(response.destroyed, true);
  assert.equal(requestDestroyed, true);
});

test('pinned HTTPS rejects accessor-backed raw response-header slots without invoking them', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  let reads = 0;
  const rawHeaders = [];
  Object.defineProperty(rawHeaders, '0', {
    enumerable:true,
    get() { reads++; return 'content-length'; }
  });
  rawHeaders[1] = '2';
  response.rawHeaders = rawHeaders;
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.deepEqual(result, {
    ok:false, code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID', statusCode:200
  });
  assert.equal(reads, 0);
  assert.equal(response.destroyed, true);
  assert.equal(requestDestroyed, true);
});

test('pinned HTTPS rejects sparse raw response-header arrays before consuming a response', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = {};
  response.complete = true;
  const rawHeaders = [];
  rawHeaders.length = 2;
  rawHeaders[1] = '2';
  response.rawHeaders = rawHeaders;
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.deepEqual(result, {
    ok:false, code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID', statusCode:200
  });
  assert.equal(response.destroyed, true);
  assert.equal(requestDestroyed, true);
});

test('pinned HTTPS accepts a stable raw response-header snapshot', async () => {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.headers = { 'content-length':'2' };
  response.rawHeaders = ['content-length', '2'];
  response.complete = true;
  const { result, requestDestroyed } = await runResponse(() => response);
  assert.equal(result.ok, true);
  assert.equal(result.code, 'PINNED_HTTPS_RESPONSE_RECEIVED');
  assert.equal(result.body, 'ok');
  assert.equal(requestDestroyed, false);
});
