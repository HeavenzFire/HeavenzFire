'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, 'intelligence');

function makePort() {
  return { messages: [], postMessage(message) { this.messages.push(message); }, start() {} };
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

test('Browser Intelligence shell reserves result geometry and defers UI module compilation', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const core = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
  assert.match(css, /\\.hf-stage\\s*\\{[^}]*aspect-ratio:16\\/7/s);
  assert.match(html, /id="result-stage"/);
  assert.match(core, /requestAnimationFrame/);
  assert.match(core, /requestIdleCallback/);
  assert.match(core, /import\\('\\.\\/ui\\.js'\\)/);
  assert.doesNotMatch(core, /import\\s+.*from\\s+['"]\\.\\/ui\\.js/);
});

test('SharedWorker fans one deduplicated stream out to all subscribers', async () => {
  let resolveFetch;
  let fetchCount = 0;
  const connect = loadHub(() => {
    fetchCount += 1;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const first = makePort(), second = makePort();
  connect({ ports: [first] });
  connect({ ports: [second] });
  const message = { t: 'S', id: 'same-job', p: { messages: [{ role: 'user', content: 'hello' }] } };
  const one = first.onmessage({ data: message });
  const two = second.onmessage({ data: message });
  const payload = 'data: {"choices":[{"delta":{"content":"ok"}}]}\\n\\n';
  resolveFetch(new Response(payload, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  await Promise.all([one, two]);
  assert.equal(fetchCount, 1);
  assert.ok(first.messages.some(item => item.t === 'K'));
  assert.ok(second.messages.some(item => item.t === 'K'));
  assert.ok(first.messages.some(item => item.t === 'C'));
  assert.ok(second.messages.some(item => item.t === 'C'));
});

test('SharedWorker rejects reused request IDs with different payloads', async () => {
  let resolveFetch;
  const connect = loadHub(() => new Promise(resolve => { resolveFetch = resolve; }));
  const first = makePort(), second = makePort();
  connect({ ports: [first] });
  connect({ ports: [second] });
  const one = first.onmessage({ data: { t: 'S', id: 'collision', p: { messages: [{ role: 'user', content: 'one' }] } } });
  await second.onmessage({ data: { t: 'S', id: 'collision', p: { messages: [{ role: 'user', content: 'two' }] } } });
  assert.equal(second.messages[0].error, 'request_id_conflict');
  resolveFetch(new Response('data: [DONE]\\n\\n', { status: 200 }));
  await one;
});

test('SharedWorker cancellation is delivered to the requesting port and aborts unshared work', async () => {
  const connect = loadHub((url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  const port = makePort();
  connect({ ports: [port] });
  const running = port.onmessage({ data: { t: 'S', id: 'cancel-me', p: { messages: [{ role: 'user', content: 'wait' }] } } });
  await port.onmessage({ data: { t: 'X', id: 'cancel-me' } });
  await running;
  assert.ok(port.messages.some(item => item.t === 'A'));
});

test('UI and service worker never cache inference API responses', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(sw, /url\\.pathname\\.includes\\('\\/api\\/'\\)/);
  assert.match(sw, /request\\.method !== 'GET'/);
});
