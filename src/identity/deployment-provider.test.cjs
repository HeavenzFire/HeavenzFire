'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  createIdentityDispatchGate,
  loadPinnedIdentityProvider
} = require('./deployment-provider.cjs');

const request = { taskId: 't1', approvalId: 'a1' };
const identity = {
  decision: 1,
  taskId: 't1',
  approvalId: 'a1',
  identityId: 'worker',
  keyId: 'ed25519:k'
};
const allow = { decision: 1, taskId: 't1', approvalId: 'a1' };

test('identity and autonomy gates must both allow the same task', async () => {
  const gate = createIdentityDispatchGate(
    { authorizeDispatch: async () => identity, trustGeneration: 2 },
    async () => allow
  );
  const result = await gate(request);
  assert.equal(result.decision, 1);
  assert.equal(result.identityId, 'worker');
  assert.equal(result.trustGeneration, 2);
});

test('identity abstention, scope mismatch, and autonomy abstention fail closed', async () => {
  const identityAbstention = createIdentityDispatchGate(
    { authorizeDispatch: async () => ({ ...identity, decision: 0 }) },
    async () => allow
  );
  const identityScopeMismatch = createIdentityDispatchGate(
    { authorizeDispatch: async () => ({ ...identity, taskId: 'other' }) },
    async () => allow
  );
  const admissionAbstention = createIdentityDispatchGate(
    { authorizeDispatch: async () => identity },
    async () => ({ ...allow, decision: 0 })
  );

  assert.equal((await identityAbstention(request)).decision, 0);
  assert.equal((await identityScopeMismatch(request)).decision, 0);
  assert.equal((await admissionAbstention(request)).decision, 0);
});

test('pinned provider loader compiles the exact digest-verified bytes, bypassing require.cache', async t => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-provider-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  const providerPath = path.join(workspace, 'provider.cjs');
  const source = [
    'exports.createIdentityAuthorizationProvider = async () => ({',
    '  authorizeDispatch: async () => ({}),',
    '  trustGeneration: 4,',
    '  checkpointRevision: "r4",',
    '  close: async () => {}',
    '});',
    ''
  ].join('\n');
  await fs.writeFile(providerPath, source);
  const digest = crypto.createHash('sha256').update(source).digest('hex');

  await assert.rejects(
    loadPinnedIdentityProvider({
      modulePath: providerPath,
      moduleSha256: '0'.repeat(64),
      workspace
    }),
    /identity_provider_digest_mismatch/
  );

  const resolved = require.resolve(providerPath);
  const previousCacheEntry = require.cache[resolved];
  require.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    exports: {
      createIdentityAuthorizationProvider: async () => ({
        authorizeDispatch: async () => ({}),
        trustGeneration: 999,
        checkpointRevision: 'poisoned-cache',
        close: async () => {}
      })
    }
  };

  try {
    const loaded = await loadPinnedIdentityProvider({
      modulePath: providerPath,
      moduleSha256: digest,
      workspace
    });
    assert.equal(loaded.trustGeneration, 4);
    assert.equal(loaded.checkpointRevision, 'r4');
    await loaded.close();
  } finally {
    if (previousCacheEntry) require.cache[resolved] = previousCacheEntry;
    else delete require.cache[resolved];
  }
});

test('pinned provider loader rejects paths outside workspace', async t => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-workspace-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));

  await assert.rejects(
    loadPinnedIdentityProvider({
      modulePath: path.join(os.tmpdir(), 'not-present.cjs'),
      moduleSha256: 'a'.repeat(64),
      workspace
    }),
    /identity_provider_path_outside_workspace/
  );
});
