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
  assert.match(css, /\.hf-stage\s*\{[^}]*aspect-ratio:16\/7/s);
  assert.match(html, /id="result-stage"/);
  assert.match(core, /requestAnimationFrame/);
  assert.match(core, /requestIdleCallback/);
  assert.match(core, /import\('\.\/ui\.js'\)/);
  assert.doesNotMatch(core, /import\s+.*from\s+['"]\.\/ui\.js/);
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
