import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createComfyUIAdapter } from './comfyui-adapter.mjs';

class FakeWebSocket {
  static latest;
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    FakeWebSocket.latest = this;
    queueMicrotask(() => this.emit('open', {}));
  }
  addEventListener(name, fn) {
    const list = this.listeners.get(name) ?? [];
    list.push(fn); this.listeners.set(name, list);
  }
  emit(name, event) {
    for (const fn of this.listeners.get(name) ?? []) fn(event);
  }
  close() { this.closed = true; }
}

test('uses fixed workflow, waits for completion event, and writes output under assets', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'psi-comfy-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? 'GET', body: init.body });
    if (url.endsWith('/prompt')) {
      return {
        ok: true,
        json: async () => {
          setImmediate(() => FakeWebSocket.latest.emit('message', {
            data: JSON.stringify({ type: 'executing', data: { prompt_id: 'prompt-1', node: null } })
          }));
          return { prompt_id: 'prompt-1' };
        }
      };
    }
    if (url.endsWith('/history/prompt-1')) {
      return { ok: true, json: async () => ({
        'prompt-1': { outputs: { '9': { images: [{ filename: 'result.webp', subfolder: '', type: 'output' }] } } }
      }) };
    }
    if (url.includes('/view?')) {
      return { ok: true, arrayBuffer: async () => Uint8Array.from([1, 2, 3, 4]).buffer };
    }
    throw new Error('Unexpected URL ' + url);
  };
  const adapter = createComfyUIAdapter({
    assetsRoot: root, WebSocketImpl: FakeWebSocket, fetchImpl,
    workflowBuilders: {
      'text-to-animation': async ({ prompt, parameters }) => ({
        workflow: { '1': { class_type: 'trusted-fixed-node', inputs: { prompt, frames: parameters.frames } } },
        outputNodeId: '9', extension: '.webp', mediaType: 'image/webp',
        maxBytes: 1024, model: 'fixture-model', workflowId: 'fixture-v1'
      })
    }
  });
  const result = await adapter.execute({ jobId: 'job-1', operation: 'text-to-animation',
    prompt: 'test motion', parameters: { frames: 4 } });
  assert.equal(result.providerPromptId, 'prompt-1');
  assert.equal(result.mediaType, 'image/webp');
  assert.equal(result.model, 'fixture-model');
  assert.equal((await import('node:fs/promises')).stat(result.outputPath).then(s => s.size).then(n => n), 4);
  assert.equal(calls.filter(c => c.url.endsWith('/prompt')).length, 1);
  assert.equal(calls.filter(c => c.url.endsWith('/history/prompt-1')).length, 1);
  assert.equal(FakeWebSocket.latest.closed, true);
});

test('rejects non-loopback ComfyUI endpoints', () => {
  assert.throws(() => createComfyUIAdapter({
    baseUrl: 'http://0.0.0.0:8188', assetsRoot: 'C:/tmp',
    workflowBuilders: {}, WebSocketImpl: FakeWebSocket, fetchImpl: async () => {}
  }), /loopback endpoint/);
});
