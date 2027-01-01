'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { META_TOOLS, createMetaRouter, createVerifiedMetaRouter } = require('./meta-router.cjs');
const { TOOL_CATALOG } = require('./tool-catalog.cjs');
const { approvalPayload, canonicalJson } = require('./adapter-loader.cjs');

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
    adapterPath: 'adapter.bin',
    sandboxProfile: 'strict-no-egress',
    timeoutMs: 5000,
    maxOutputBytes: 4096,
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

test('default discovery catalog lists 18 existing tools but keeps every adapter disabled', async () => {
  const router = createMetaRouter({ now: () => now });
  const discovered = router.discoverTools();
  assert.equal(TOOL_CATALOG.length, 18);
  assert.equal(discovered.length, 18);
  assert.ok(discovered.every(tool => tool.enabled === false && tool.approved === false && tool.adapterDigest === null));
  await assert.rejects(
    router.invokeTool({ toolId: 'browser.browser_snapshot', arguments: { sessionId: 's1' } }),
    /not_approved/
  );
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

test('catalog array schemas enforce item types and bounds', async () => {
  const m = manifest({
    inputSchema: {
      type: 'object',
      properties: { origins: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string' } } },
      required: ['origins'],
      additionalProperties: false
    }
  });
  const router = createMetaRouter({ manifests: [m], adapters: new Map([['browser-platform', adapter()]]), now: () => now });
  await assert.rejects(router.invokeTool({ toolId: m.toolId, arguments: { origins: [] } }), /origins must match the manifest array schema/);
});

test('verified router keeps the default catalog discoverable but inactive', async () => {
  const router = await createVerifiedMetaRouter({ now: () => now });
  assert.equal(router.discoverTools().length, 18);
  await assert.rejects(
    router.invokeTool({ toolId: 'browser.browser_snapshot', arguments: { sessionId: 's1' } }),
    /not_approved/
  );
});

test('verified router refuses activation when an approved manifest has no sandbox host', async () => {
  const keys = crypto.generateKeyPairSync('ed25519');
  const approved = manifest({
    adapterPath: 'adapter.bin',
    sandboxProfile: 'strict-no-egress'
  });
  approved.approvalSignature = crypto.sign(
    null, Buffer.from(canonicalJson(approvalPayload(approved))), keys.privateKey
  ).toString('base64url');
  await assert.rejects(
    createVerifiedMetaRouter({
      manifests: [approved],
      adapterRoot: '.',
      approvalPublicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      sandboxPublicKey: 'not-a-key',
      now: () => now
    }),
    /sandbox_host_unavailable/
  );
});

test('duplicate manifest IDs are rejected at router construction', () => {
  assert.throws(() => createMetaRouter({ manifests: [manifest(), manifest()], now: () => now }), /duplicate/);
});
