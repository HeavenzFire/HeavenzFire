import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CreativeAgent } from './agent.mjs';

async function fixture(t, { ram = 4e9, vram = 2e9, delay = 0 } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'psi-suite-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assets = path.join(root, 'assets');
  await mkdir(assets, { recursive: true });
  const agent = new CreativeAgent({
    storageRoot: root,
    measureResources: async () => ({ freeRamBytes: ram, freeVramBytes: vram }),
    adapters: {
      image: { backend: 'mock-image', async execute({ jobId }) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const outputPath = path.join(assets, jobId + '.png');
        await writeFile(outputPath, Buffer.from('image-output'));
        return { outputPath, mediaType: 'image/png', model: 'mock' };
      }},
      video: { backend: 'mock-video', async execute({ jobId }) {
        const outputPath = path.join(assets, jobId + '.webp');
        await writeFile(outputPath, Buffer.from('video-output'));
        return { outputPath, mediaType: 'image/webp', model: 'mock' };
      }}
    }
  });
  await agent.initialize();
  return { agent, root };
}

const waitFor = async (agent, id) => {
  while (true) {
    const job = agent.getJob(id);
    if (['completed', 'failed'].includes(job.status)) return job;
    await new Promise(resolve => setImmediate(resolve));
  }
};

test('submits allowlisted work and writes a verifiable SHA-256 receipt', async t => {
  const { agent } = await fixture(t);
  const job = await agent.submit({ userId: 'test-user', operation: 'text-to-image',
    prompt: 'a small test', parameters: {}, idempotencyKey: 'request-0001' });
  const done = await waitFor(agent, job.id);
  assert.equal(done.status, 'completed');
  const receipt = await agent.readReceipt(done.receiptId);
  assert.equal(receipt.status, 'completed');
  assert.equal(receipt.output.sha256.length, 64);
  assert.equal(receipt.output.bytes, 12);
});

test('rejects unallowlisted operations before enqueue', async t => {
  const { agent } = await fixture(t);
  await assert.rejects(agent.submit({ userId: 'u', operation: 'run-shell',
    prompt: '', parameters: {}, idempotencyKey: 'request-0002' }), /not allowlisted/);
});

test('closes admission when RAM is below threshold', async t => {
  const { agent } = await fixture(t, { ram: 100 });
  await assert.rejects(agent.submit({ userId: 'u', operation: 'text-to-image',
    prompt: '', parameters: {}, idempotencyKey: 'request-0003' }), e => e.code === 'RESOURCE_GATE_CLOSED');
});

test('idempotency key returns same job and does not duplicate work', async t => {
  const { agent } = await fixture(t, { delay: 15 });
  const args = { userId: 'u', operation: 'text-to-image', prompt: 'one',
    parameters: {}, idempotencyKey: 'request-0004' };
  const first = await agent.submit(args);
  const second = await agent.submit(args);
  assert.equal(first.id, second.id);
  assert.equal(agent.listJobs().length, 1);
  assert.equal((await waitFor(agent, first.id)).status, 'completed');
});

test('rejects output outside the shared asset root', async t => {
  const { agent, root } = await fixture(t);
  const outside = path.join(root, 'outside.png');
  await writeFile(outside, Buffer.from('escape'));
  const rogue = new CreativeAgent({
    storageRoot: root,
    measureResources: async () => ({ freeRamBytes: 4e9, freeVramBytes: 2e9 }),
    adapters: { image: { async execute() { return { outputPath: outside, mediaType: 'image/png' }; } } }
  });
  await rogue.initialize();
  const job = await rogue.submit({ userId: 'u', operation: 'text-to-image',
    prompt: '', parameters: {}, idempotencyKey: 'request-0005' });
  const done = await waitFor(rogue, job.id);
  assert.equal(done.status, 'failed');
  assert.match(done.error, /outside the suite asset directory/);
  const receipt = await rogue.readReceipt(done.receiptId);
  assert.equal(receipt.status, 'failed');
  assert.equal(Object.hasOwn(receipt, 'output'), false);
});

test('serializes work to a single active adapter execution', async t => {
  let active = 0, peak = 0;
  const root = await mkdtemp(path.join(os.tmpdir(), 'psi-serial-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assets = path.join(root, 'assets'); await mkdir(assets, { recursive: true });
  const agent = new CreativeAgent({ storageRoot: root,
    measureResources: async () => ({ freeRamBytes: 4e9, freeVramBytes: 2e9 }),
    adapters: { image: { async execute({ jobId }) {
      active++; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 20));
      const outputPath = path.join(assets, jobId + '.png');
      await writeFile(outputPath, 'serial');
      active--;
      return { outputPath, mediaType: 'image/png' };
    }}}
  });
  await agent.initialize();
  const a = await agent.submit({ userId: 'u', operation: 'text-to-image', prompt: 'a', parameters: {}, idempotencyKey: 'serial-0001' });
  const b = await agent.submit({ userId: 'u', operation: 'text-to-image', prompt: 'b', parameters: {}, idempotencyKey: 'serial-0002' });
  await Promise.all([waitFor(agent, a.id), waitFor(agent, b.id)]);
  assert.equal(peak, 1);
});

test('rejects arbitrary workflow graph injection and unknown parameters', async t => {
  const { agent } = await fixture(t);
  await assert.rejects(agent.submit({ userId: 'u', operation: 'text-to-image',
    prompt: '', parameters: { workflow: { nodes: [] } }, idempotencyKey: 'request-0006' }),
    /Parameter is not allowlisted/);
  await assert.rejects(agent.submit({ userId: 'u', operation: 'comfy-workflow',
    prompt: '', parameters: { workflowId: 'untrusted-workflow' }, idempotencyKey: 'request-0007' }),
    /Workflow is not in the server-side allowlist/);
});

test('failed execution still consumes quota and cannot be retried for free', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'psi-quota-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const agent = new CreativeAgent({ storageRoot: root, quota: { dailyUnits: 1 },
    measureResources: async () => ({ freeRamBytes: 4e9, freeVramBytes: 2e9 }),
    adapters: { image: { async execute() { throw new Error('provider failed'); } } }
  });
  await agent.initialize();
  const job = await agent.submit({ userId: 'u', operation: 'text-to-image',
    prompt: '', parameters: {}, idempotencyKey: 'quota-00001' });
  const done = await waitFor(agent, job.id);
  assert.equal(done.status, 'failed');
  await assert.rejects(agent.submit({ userId: 'u', operation: 'text-to-image',
    prompt: '', parameters: {}, idempotencyKey: 'quota-00002' }), e => e.code === 'DAILY_QUOTA');
});

test('persists receipts, idempotency and quota accounting across restart', async t => {
  const { agent, root } = await fixture(t);
  const args = { userId: 'persistent-user', operation: 'text-to-image',
    prompt: 'persist me', parameters: {}, idempotencyKey: 'persist-0001' };
  const first = await agent.submit(args);
  const done = await waitFor(agent, first.id);
  assert.equal(done.status, 'completed');
  const restarted = new CreativeAgent({
    storageRoot: root,
    measureResources: async () => ({ freeRamBytes: 4e9, freeVramBytes: 2e9 }),
    adapters: { image: { async execute() { throw new Error('must not replay'); } } }
  });
  await restarted.initialize();
  assert.equal(restarted.getJob(first.id, 'persistent-user').status, 'completed');
  assert.equal((await restarted.submit(args)).id, first.id);
  assert.equal(restarted.listJobs().length, 1);
});
