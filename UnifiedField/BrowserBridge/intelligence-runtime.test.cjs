'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, 'intelligence');

function makePort(autoAck = false) {
  return {
    messages: [],
    onmessage: null,
    postMessage(message) {
      this.messages.push(message);
      if (autoAck && message.t === 'K' && this.onmessage) {
        this.onmessage({ data: { t: 'D', id: message.id, seq: message.seq } });
      }
    },
    start() {},
    close() { this.closed = true; }
  };
}
function loadHub(fetchImpl) {
  const self = {};
  const context = {
    self, Map, Set, AbortController, TextDecoder, Response, ReadableStream,
    fetch: fetchImpl, JSON, String, Error
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'hub.js'), 'utf8'), context);
  return self.onconnect;
}
function connectPort(connect, port) { connect({ ports: [port] }); }
const request = (id, content, extra = {}) => ({
  t: 'S', id, p: { messages: [{ role: 'user', content }], ...extra }
});
const sse = content => new Response(
  'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n',
  { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }
);
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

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

test('SharedWorker deduplicates identical payloads across distinct per-tab request IDs', async () => {
  let resolveFetch;
  let fetchCount = 0;
  const connect = loadHub(() => {
    fetchCount += 1;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const first = makePort(true), second = makePort(true);
  connectPort(connect, first);
  connectPort(connect, second);
  const one = first.onmessage({ data: request('tab-one-request', 'hello') });
  const two = second.onmessage({ data: request('tab-two-request', 'hello') });
  resolveFetch(sse('shared result'));
  await Promise.all([one, two]);
  await tick();
  assert.equal(fetchCount, 1);
  assert.ok(first.messages.some(item => item.t === 'K' && item.id === 'tab-one-request'));
  assert.ok(second.messages.some(item => item.t === 'K' && item.id === 'tab-two-request'));
  assert.ok(first.messages.some(item => item.t === 'C' && item.id === 'tab-one-request'));
  assert.ok(second.messages.some(item => item.t === 'C' && item.id === 'tab-two-request'));
});

test('SharedWorker scopes request IDs to a port and rejects reuse while pending', async () => {
  const resolvers = [];
  const connect = loadHub(() => new Promise(resolve => { resolvers.push(resolve); }));
  const first = makePort(true), second = makePort(true);
  connectPort(connect, first);
  connectPort(connect, second);
  const one = first.onmessage({ data: request('same-id', 'first payload') });
  await second.onmessage({ data: request('same-id', 'different payload') });
  assert.ok(!second.messages.some(item => item.t === 'E'));
  await first.onmessage({ data: request('same-id', 'first payload') });
  assert.ok(first.messages.some(item => item.t === 'E' && item.error === 'request_id_in_use'));
  assert.equal(resolvers.length, 2);
  resolvers[0](sse('first complete'));
  resolvers[1](sse('second complete'));
  await one;
  await tick();
  assert.ok(first.messages.some(item => item.t === 'C'));
  assert.ok(second.messages.some(item => item.t === 'C'));
});

test('Cancelling one deduplicated subscriber does not abort work needed by another tab', async () => {
  let resolveFetch;
  let signal;
  const connect = loadHub((url, options) => {
    signal = options.signal;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const first = makePort(), second = makePort(true);
  connectPort(connect, first);
  connectPort(connect, second);
  const one = first.onmessage({ data: request('cancel-this-tab', 'same task') });
  const two = second.onmessage({ data: request('keep-this-tab', 'same task') });
  await first.onmessage({ data: { t: 'X', id: 'cancel-this-tab' } });
  assert.ok(first.messages.some(item => item.t === 'A' && item.id === 'cancel-this-tab'));
  assert.equal(signal.aborted, false);
  resolveFetch(sse('still running'));
  await Promise.all([one, two]);
  await tick();
  assert.ok(!first.messages.some(item => item.t === 'K'));
  assert.ok(second.messages.some(item => item.t === 'K' && item.id === 'keep-this-tab'));
  assert.ok(second.messages.some(item => item.t === 'C'));
});

test('SharedWorker applies bounded chunk backpressure and delays completion until ACKs', async () => {
  let resolveFetch;
  const connect = loadHub(() => new Promise(resolve => { resolveFetch = resolve; }));
  const port = makePort(false);
  connectPort(connect, port);
  const started = port.onmessage({ data: request('slow-reader', 'large response') });
  const body = 'x'.repeat(6 * 16 * 1024);
  resolveFetch(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  await started;
  await tick();
  assert.equal(port.messages.filter(item => item.t === 'K').length, 4);
  assert.ok(!port.messages.some(item => item.t === 'C'));
  const acknowledged = new Set();
  const acknowledgePending = () => {
    for (const item of port.messages.filter(item => item.t === 'K' && !acknowledged.has(item.seq))) {
      acknowledged.add(item.seq);
      port.onmessage({ data: { t: 'D', id: item.id, seq: item.seq } });
    }
  };
  acknowledgePending();
  await tick();
  assert.equal(port.messages.filter(item => item.t === 'K').length, 6);
  acknowledgePending();
  assert.ok(port.messages.some(item => item.t === 'C'));
});

test('SharedWorker cancels unshared work and removes a disconnected port', async () => {
  let signal;
  const connect = loadHub((url, options) => new Promise((resolve, reject) => {
    signal = options.signal;
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const port = makePort();
  connectPort(connect, port);
  const running = port.onmessage({ data: request('disconnect-me', 'wait') });
  await port.onmessage({ data: { t: 'BYE' } });
  await running;
  assert.equal(signal.aborted, true);
  assert.equal(port.closed, true);
});

test('SharedWorker rejects non-SSE upstream responses', async () => {
  const connect = loadHub(async () => new Response('not an event stream', { status: 200 }));
  const port = makePort();
  connectPort(connect, port);
  await port.onmessage({ data: request('bad-content-type', 'hello') });
  await tick();
  assert.ok(port.messages.some(item => item.t === 'E' && item.error === 'inference_content_type_invalid'));
});

test('UI parses complete SSE events and batches DOM updates to animation frames', () => {
  const ui = fs.readFileSync(path.join(ROOT, 'ui.js'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(ui, /requestAnimationFrame\(flushOutput\)/);
  assert.match(ui, /port\.postMessage\(\{ t: 'D', id: activeId, seq: data\.seq \}\)/);
  assert.match(ui, /layout-shift/);
  assert.match(ui, /clsSessionStart/);
  assert.match(ui, /t: 'BYE'/);
  assert.match(sw, /url\.pathname\.includes\('\/api\/'\)/);
  assert.match(sw, /request\.method !== 'GET'/);
});
