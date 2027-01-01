'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { META_TOOLS, createMetaRouter } = require('./meta-router.cjs');

const digest = 'a'.repeat(64);
const now = 1_800_000_000_000;
function manifest(overrides = {}) {
  return {
    toolId: 'browser.snapshot',
    name: 'browser_snapshot',
    version: '1.0.0',
    description: 'Read a bounded browser snapshot.',
    inputSchema: {
      type: 'object',
      properties: { sessionId: { type: 'string' } },
      required: ['sessionId'],
      additionalProperties: false
    },
    adapterId: 'browser-platform',
    adapterDigest: digest,
    risk: 'read',
    scope: ['browser-session'],
    enabled: true,
    approved: true,
    approvalExpiresAt: now + 60000,
    costPolicy: 'free_or_owned',
    egress: { mode: 'deny' },
    ...overrides
  };
}
function adapter(overrides = {}) {
  return {
    digest,
    pinned: true,
    sandboxed: true,
    egressMode: 'deny',
    invoke: async args => ({ captured: args.sessionId }),
    ...overrides
  };
}

test('meta-router exposes exactly discover_tools and invoke_tool', () => {
  assert.deepEqual(META_TOOLS.map(tool => tool.name), ['discover_tools', 'invoke_tool']);
  const router = createMetaRouter({ manifests: [], now: () => now });
  assert.deepEqual(router.tools.map(tool => tool.name), ['discover_tools', 'invoke_tool']);
});

test('discovery lists manifests but does not imply invocation authorization', async () => {
  const router = createMetaRouter({ manifests: [manifest({ approved: false })], now: () => now });
  const listed = router.discoverTools();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].approved, false);
  await assert.rejects(router.invokeTool({ toolId: 'browser.snapshot', arguments: { sessionId: 's1' } }), /not_approved/);
});

test('no manifest means no invocation; adapter_run is not a privileged escape hatch', async () => {
  const router = createMetaRouter({ manifests: [], adapters: new Map(), now: () => now });
  await assert.rejects(router.invokeTool({ toolId: 'adapter_run', arguments: {} }), /no_manifest/);
  await assert.rejects(router.call('adapter_run', {}), /only_discover_tools_and_invoke_tool/);
});

test('invocation requires matching pinned, sandboxed, egress-denied adapter digest', async () => {
  const calls = [];
  const good = adapter({ invoke: async (args, context) => { calls.push({ args, context }); return { ok: true }; } });
  const router = createMetaRouter({
    manifests: [manifest()],
    adapters: new Map([['browser-platform', good]]),
    now: () => now
  });
  const result = await router.invokeTool({ toolId: 'browser.snapshot', arguments: { sessionId: 's1' } });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].context.egressMode, 'deny');

  for (const bad of [
    adapter({ digest: 'b'.repeat(64) }),
    adapter({ pinned: false }),
    adapter({ sandboxed: false }),
    adapter({ egressMode: 'allow' })
  ]) {
    const blocked = createMetaRouter({
      manifests: [manifest()],
      adapters: new Map([['browser-platform', bad]]),
      now: () => now
    });
    await assert.rejects(blocked.invokeTool({ toolId: 'browser.snapshot', arguments: { sessionId: 's1' } }));
  }
});

test('expired approval, non-free cost, egress policy, and invalid args fail closed', async () => {
  const cases = [
    [manifest({ approvalExpiresAt: now }), adapter()],
    [manifest({ costPolicy: 'paid' }), adapter()],
    [manifest({ egress: { mode: 'allow' } }), adapter()],
    [manifest(), adapter()]
  ];
  for (const [m, a] of cases) {
    const router = createMetaRouter({ manifests: [m], adapters: new Map([['browser-platform', a]]), now: () => now });
    const args = m === cases[3][0] ? { sessionId: 1 } : { sessionId: 's1' };
    if (m === cases[3][0]) await assert.rejects(router.invokeTool({ toolId: m.toolId, arguments: args }), /must be a string/);
    else await assert.rejects(router.invokeTool({ toolId: m.toolId, arguments: args }));
  }
});

test('duplicate manifest IDs are rejected at router construction', () => {
  assert.throws(() => createMetaRouter({ manifests: [manifest(), manifest()], now: () => now }), /duplicate/);
});
