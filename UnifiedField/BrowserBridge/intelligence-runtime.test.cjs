'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, 'intelligence');

function makePort() {
  const port = {
    messages: [],
    waiters: [],
    postMessage(message) {
      this.messages.push(message);
      for (let index = this.waiters.length - 1; index >= 0; index -= 1) {
        const waiter = this.waiters[index];
        if (waiter.predicate(message)) {
          this.waiters.splice(index, 1);
          waiter.resolve(message);
        }
      }
    },
    start() {}
  };
  return port;
}
function waitFor(port, predicate) {
  const existing = port.messages.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise(resolve => port.waiters.push({ predicate, resolve }));
}
function loadHub(fetchImpl) {
  const self = {};
  const context = {
    self, Map, Set, WeakMap, AbortController, TextDecoder, Response, ReadableStream,
    fetch: fetchImpl, JSON, String, Error
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'hub.js'), 'utf8'), context);
  return self.onconnect;
}

test('Browser Intelligence shell reserves result geometry and defers UI module compilation', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const core = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
  const ui = fs.readFileSync(path.join(ROOT, 'ui.js'), 'utf8');
  assert.match(css, /\.hf-stage\s*\{[^}]*aspect-ratio:16\/7/s);
  assert.match(html, /id="result-stage"/);
  assert.match(core, /requestAnimationFrame/);
  assert.match(core, /requestIdleCallback/);
  assert.match(core, /observe\(\{ type: 'layout-shift', buffered: true \}\)/);
  assert.match(core, /entry.startTime - clsLastShift >= 1000/);
  assert.match(core, /entry.startTime - clsSessionStart >= 5000/);
  assert.match(core, /largest-contentful-paint/);
  assert.match(ui, /hf:metrics/);
  assert.match(ui, /lcp-value/);
  assert.match(html, /id="lcp-value"/);
  assert.match(core, /import\('\.\/ui\.js'\)/);
  assert.doesNotMatch(core, /import\s+.*from\s+['"]\.\/ui\.js/);
});

test('SharedWorker announces protocol readiness before accepting requests', () => {
  const connect = loadHub(() => Promise.resolve(new Response('data: [DONE]\\n\\n', {
    status: 200, headers: { 'Content-Type': 'text/event-stream' }
  })));
  const port = makePort();
  connect({ ports: [port] });
  assert.ok(port.messages.some(item => item.t === 'R' && item.protocol === 1));
});

test('SharedWorker deduplicates identical payloads and streams to independent subscribers', async () => {
  let resolveFetch;
  let fetchCount = 0;
  const connect = loadHub(() => {
    fetchCount += 1;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const first = makePort(), second = makePort();
  connect({ ports: [first] });
  connect({ ports: [second] });
  const payload = { messages: [{ role: 'user', content: 'hello' }] };
  const firstChunk = waitFor(first, item => item.t === 'K');
  const secondChunk = waitFor(second, item => item.t === 'K');
  first.onmessage({ data: { t: 'S', id: 'request-one', p: payload } });
  second.onmessage({ data: { t: 'S', id: 'request-two', p: payload } });
  assert.equal(fetchCount, 1);
  const stream = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n';
  resolveFetch(new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  const [a, b] = await Promise.all([firstChunk, secondChunk]);
  assert.equal(a.id, 'request-one');
  assert.equal(b.id, 'request-two');
  const firstDone = waitFor(first, item => item.t === 'C');
  const secondDone = waitFor(second, item => item.t === 'C');
  await first.onmessage({ data: { t: 'D', id: a.id, seq: a.seq } });
  await second.onmessage({ data: { t: 'D', id: b.id, seq: b.seq } });
  await Promise.all([firstDone, secondDone]);
});

test('SharedWorker prevents request ID reuse within one port', async () => {
  let resolveFetch;
  const connect = loadHub(() => new Promise(resolve => { resolveFetch = resolve; }));
  const port = makePort();
  connect({ ports: [port] });
  const completed = waitFor(port, item => item.t === 'C' && item.id === 'fixed-id');
  port.onmessage({ data: { t: 'S', id: 'fixed-id', p: { messages: [{ role: 'user', content: 'one' }] } } });
  await port.onmessage({ data: { t: 'S', id: 'fixed-id', p: { messages: [{ role: 'user', content: 'two' }] } } });
  assert.ok(port.messages.some(item => item.t === 'E' && item.error === 'request_id_in_use'));
  resolveFetch(new Response('data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  const chunk = waitFor(port, item => item.t === 'K' && item.id === 'fixed-id');
  const firstChunk = await chunk;
  await port.onmessage({ data: { t: 'D', id: firstChunk.id, seq: firstChunk.seq } });
  await completed;
});

test('SharedWorker cancellation is delivered and aborts work with no remaining subscribers', async () => {
  const connect = loadHub((url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const port = makePort();
  connect({ ports: [port] });
  const cancelled = waitFor(port, item => item.t === 'A' && item.id === 'cancel-me');
  port.onmessage({ data: { t: 'S', id: 'cancel-me', p: { messages: [{ role: 'user', content: 'wait' }] } } });
  await port.onmessage({ data: { t: 'X', id: 'cancel-me' } });
  await cancelled;
});

test('UI and service worker never cache inference API responses', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(sw, /url\.pathname\.includes\('\/api\/'\)/);
  assert.match(sw, /request\.method !== 'GET'/);
  const ui = fs.readFileSync(path.join(ROOT, 'ui.js'), 'utf8');
  assert.match(ui, /port\.postMessage\(\{ t: 'D', id: activeId, seq: data\.seq \}\)/);
  assert.match(ui, /window\.addEventListener\('pagehide'/);
});


test('SharedWorker cancellation of one deduplicated subscriber preserves the other subscriber', async () => {
  let resolveFetch;
  let signal;
  const connect = loadHub((url, options) => {
    signal = options.signal;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const first = makePort(), second = makePort();
  connect({ ports: [first] });
  connect({ ports: [second] });
  const firstChunk = waitFor(first, item => item.t === 'K');
  const secondChunk = waitFor(second, item => item.t === 'K');
  first.onmessage({ data: { t: 'S', id: 'cancel-tab', p: { messages: [{ role: 'user', content: 'shared' }] } } });
  second.onmessage({ data: { t: 'S', id: 'keep-tab', p: { messages: [{ role: 'user', content: 'shared' }] } } });
  const cancelled = waitFor(first, item => item.t === 'A' && item.id === 'cancel-tab');
  first.onmessage({ data: { t: 'X', id: 'cancel-tab' } });
  await cancelled;
  assert.equal(signal.aborted, false);
  resolveFetch(new Response('data: {"choices":[{"delta":{"content":"survives"}}]}\n\n', {
    status: 200, headers: { 'Content-Type': 'text/event-stream' }
  }));
  const b = await secondChunk;
  assert.equal(b.id, 'keep-tab');
  assert.equal(first.messages.some(item => item.t === 'K'), false);
  const completed = waitFor(second, item => item.t === 'C' && item.id === 'keep-tab');
  second.onmessage({ data: { t: 'D', id: b.id, seq: b.seq } });
  await completed;
  assert.equal(signal.aborted, false);
});

test('SharedWorker caps each subscriber at four in-flight chunks until ACK', async () => {
  let resolveFetch;
  const connect = loadHub(() => new Promise(resolve => { resolveFetch = resolve; }));
  const port = makePort();
  connect({ ports: [port] });
  const chunks = Array.from({ length: 6 }, (_, index) => waitFor(port, item => item.t === 'K' && item.seq === index + 1));
  port.onmessage({ data: { t: 'S', id: 'bounded-reader', p: { messages: [{ role: 'user', content: 'stream' }] } } });
  resolveFetch(new Response('x'.repeat(6 * 16 * 1024), {
    status: 200, headers: { 'Content-Type': 'text/event-stream' }
  }));
  const firstFour = await Promise.all(chunks.slice(0, 4));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(port.messages.filter(item => item.t === 'K').length, 4);
  assert.ok(!port.messages.some(item => item.t === 'C'));
  const finalTwo = Promise.all(chunks.slice(4));
  for (const chunk of firstFour) port.onmessage({ data: { t: 'D', id: chunk.id, seq: chunk.seq } });
  const last = await finalTwo;
  const completed = waitFor(port, item => item.t === 'C' && item.id === 'bounded-reader');
  for (const chunk of last) port.onmessage({ data: { t: 'D', id: chunk.id, seq: chunk.seq } });
  await completed;
});

test('SharedWorker BYE disconnect aborts an unshared request', async () => {
  let signal;
  const connect = loadHub((url, options) => new Promise((resolve, reject) => {
    signal = options.signal;
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const port = makePort();
  connect({ ports: [port] });
  port.onmessage({ data: { t: 'S', id: 'leaving-page', p: { messages: [{ role: 'user', content: 'leave' }] } } });
  port.onmessage({ data: { t: 'BYE' } });
  assert.equal(signal.aborted, true);
});

test('SharedWorker rejects successful upstream responses that are not SSE', async () => {
  const connect = loadHub(async () => new Response('plain text', { status: 200 }));
  const port = makePort();
  connect({ ports: [port] });
  const error = waitFor(port, item => item.t === 'E' && item.id === 'wrong-media-type');
  port.onmessage({ data: { t: 'S', id: 'wrong-media-type', p: { messages: [{ role: 'user', content: 'hello' }] } } });
  await error;
  assert.equal(port.messages.find(item => item.t === 'E').error, 'inference_content_type_invalid');
});


test('Aborting work remains counted against the two-job capacity until upstream settles', async () => {
  const signals = [];
  const connect = loadHub((url, options) => new Promise((resolve, reject) => {
    signals.push(options.signal);
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const first = makePort(), second = makePort(), third = makePort();
  connect({ ports: [first] });
  connect({ ports: [second] });
  connect({ ports: [third] });
  first.onmessage({ data: { t: 'S', id: 'capacity-one', p: { messages: [{ role: 'user', content: 'one' }] } } });
  second.onmessage({ data: { t: 'S', id: 'capacity-two', p: { messages: [{ role: 'user', content: 'two' }] } } });
  assert.equal(signals.length, 2);
  first.onmessage({ data: { t: 'X', id: 'capacity-one' } });
  assert.equal(signals[0].aborted, true);
  const rejected = waitFor(third, item => item.t === 'E' && item.id === 'capacity-three');
  third.onmessage({ data: { t: 'S', id: 'capacity-three', p: { messages: [{ role: 'user', content: 'three' }] } } });
  await rejected;
  assert.equal(third.messages.find(item => item.id === 'capacity-three').error, 'local_capacity_full');
  await new Promise(resolve => setTimeout(resolve, 10));
  third.onmessage({ data: { t: 'S', id: 'capacity-three-retry', p: { messages: [{ role: 'user', content: 'three' }] } } });
  assert.equal(signals.length, 3);
  second.onmessage({ data: { t: 'BYE' } });
  third.onmessage({ data: { t: 'BYE' } });
});
