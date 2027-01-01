'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandboxMetaRouter } = require('./microsandbox-meta-router.cjs');
const { approvalPayload, canonicalJson } = require('./adapter-loader.cjs');

const IMAGE = 'ghcr.io/heavenzfire/node-runner@sha256:' + 'a'.repeat(64);
const sign = (pair, value) => crypto.sign(null, Buffer.from(canonicalJson(value)), pair.privateKey).toString('base64url');
const publicPem = pair => pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();

test('factory keeps the default 18-tool catalog discoverable but inactive', async () => {
  const keys = crypto.generateKeyPairSync('ed25519');
  const router = await createMicroSandboxMetaRouter({
    sandboxSigningPrivateKey: keys.privateKey,
    image: IMAGE,
    sandbox: { async run() { throw new Error('disabled catalog must not start sandbox'); } }
  });
  assert.equal(router.tools.map(x => x.name).join(','), 'discover_tools,invoke_tool');
  assert.equal(router.discoverTools().length, 18);
  assert.ok(router.discoverTools().every(x => x.enabled === false && x.approved === false));
  await assert.rejects(router.invokeTool({ toolId: 'browser.browser_snapshot' }), /invoke_denied_not_approved/);
  await router.close();
});

test('factory loads and invokes one signed manifest through the MicroSandbox adapter host contract', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-router-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bytes = Buffer.from("module.exports = { async invoke(args) { return { echo: args.value }; } };\n");
  await fs.writeFile(path.join(root, 'adapter.cjs'), bytes, { flag: 'wx' });
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const approvalKeys = crypto.generateKeyPairSync('ed25519');
  const sandboxKeys = crypto.generateKeyPairSync('ed25519');
  const manifest = {
    toolId: 'fixture.echo',
    name: 'fixture_echo',
    version: '1.0.0',
    description: 'Test-only echo adapter.',
    adapterId: 'fixture-echo',
    adapterPath: 'adapter.cjs',
    adapterDigest: digest,
    inputSchema: {
      type: 'object',
      properties: { value: { type: 'string' } },
      required: ['value'],
      additionalProperties: false
    },
    scope: ['fixture'],
    risk: 'read',
    approvalExpiresAt: Date.now() + 60000,
    costPolicy: 'free_or_owned',
    sandboxProfile: 'microsandbox-node-worker-v1',
    egress: { mode: 'deny' },
    timeoutMs: 5000,
    maxOutputBytes: 4096,
    enabled: true,
    approved: true
  };
  manifest.approvalSignature = sign(approvalKeys, approvalPayload(manifest));
  const sandbox = {
    async run(request) {
      if (request.profile === 'node-check') return {
        passed: true, exitCode: 0, image: IMAGE,
        isolation: 'docker-container-network-disabled-readonly-staged-workspace'
      };
      const task = JSON.parse(await fs.readFile(path.join(request.workspace, 'task.json'), 'utf8'));
      return {
        passed: true, exitCode: 0, image: IMAGE,
        isolation: 'docker-container-network-disabled-readonly-staged-workspace',
        stdout: JSON.stringify({ ok: true, result: { echo: task.arguments.value } }) + '\n'
      };
    }
  };
  const router = await createMicroSandboxMetaRouter({
    manifests: [manifest],
    adapterRoot: root,
    approvalPublicKey: publicPem(approvalKeys),
    sandboxPublicKey: publicPem(sandboxKeys),
    sandboxSigningPrivateKey: sandboxKeys.privateKey,
    image: IMAGE,
    sandbox,
    now: () => Date.now()
  });
  try {
    assert.equal(router.discoverTools()[0].enabled, true);
    assert.deepEqual(await router.invokeTool({ toolId: 'fixture.echo', arguments: { value: 'router-proof' } }), { echo: 'router-proof' });
  } finally {
    await router.close();
  }
});
