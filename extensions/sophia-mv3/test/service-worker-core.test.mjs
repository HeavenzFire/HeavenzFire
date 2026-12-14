import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceWorkerCore } from '../src/service-worker-core.mjs';
import { makeEnvelope } from '../../sophia-lilith-lovelace/src/protocol.mjs';

function fakePort() {
  const messageListeners = [];
  const disconnectListeners = [];
  return {
    name: 'heavenzfire.sophia.panel.v1',
    sent: [], disconnected: false,
    onMessage: { addListener(fn) { messageListeners.push(fn); } },
    onDisconnect: { addListener(fn) { disconnectListeners.push(fn); } },
    postMessage(message) { this.sent.push(message); },
    disconnect() { this.disconnected = true; },
    emit(message) { for (const fn of messageListeners) fn(message); },
    close() { for (const fn of disconnectListeners) fn(); }
  };
}
const sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' };
const envelope = (type, sessionId, payload = {}) => makeEnvelope({
  id: crypto.randomUUID(), type, source: 'sidepanel',
  target: 'service-worker', sessionId, payload
});

test('service worker rejects foreign extension ports', () => {
  const port = fakePort();
  const core = createServiceWorkerCore({ extensionId: 'test-extension', router: {}, ledger: {}, persona: {} });
  assert.equal(core.connect(port, { ...sender, id: 'other' }), false);
  assert.equal(port.disconnected, true);
});

test('service worker requires HELLO before chat and acknowledges capabilities', async () => {
  const port = fakePort();
  const core = createServiceWorkerCore({ extensionId: 'test-extension', router: {}, ledger: {}, persona: {} });
  assert.equal(core.connect(port, sender), true);
  port.emit(envelope('CHAT_SEND', 'session-123', { text: 'hi', model: 'qwen2.5:3b' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(port.sent.length, 0);
  port.emit(envelope('HELLO', 'session-123'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(port.sent[0].type, 'HELLO_ACK');
  assert.deepEqual(port.sent[0].payload.capabilities, ['local-chat', 'ledger', 'persona-coordination', 'cancel']);
});

test('service worker streams local output and appends user and assistant to ledger', async () => {
  const port = fakePort();
  const events = [];
  const router = { async *chat({ messages, local }) {
    assert.equal(messages[0].content, 'hello');
    assert.equal(local.model, 'qwen2.5:3b');
    yield { type: 'delta', text: 'world' };
  }};
  const ledger = { async append(event) { events.push(event); } };
  const persona = {
    acquire: () => ({ granted: true, lease: { sequence: 1 } }),
    release: () => ({ released: true })
  };
  const core = createServiceWorkerCore({ extensionId: 'test-extension', router, ledger, persona });
  core.connect(port, sender);
  port.emit(envelope('HELLO', 'session-123'));
  await new Promise(resolve => setImmediate(resolve));
  port.emit(envelope('CHAT_SEND', 'session-123', { text: 'hello', model: 'qwen2.5:3b' }));
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.length, 2);
  assert.deepEqual(events.map(x => x.actor), ['user', 'sophia']);
  assert.equal(port.sent.some(x => x.type === 'CHAT_DELTA' && x.payload.text === 'world'), true);
  assert.equal(port.sent.at(-1).type, 'CHAT_DONE');
});
