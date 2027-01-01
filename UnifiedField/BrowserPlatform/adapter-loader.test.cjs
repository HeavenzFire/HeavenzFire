'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  approvalPayload, attestationPayload, canonicalJson, loadVerifiedAdapter
} = require('./adapter-loader.cjs');

const now = 1_800_000_000_000;
const approvalKeys = crypto.generateKeyPairSync('ed25519');
const sandboxKeys = crypto.generateKeyPairSync('ed25519');
const publicPem = pair => pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const sign = (pair, value) => crypto.sign(null, Buffer.from(canonicalJson(value)), pair.privateKey).toString('base64url');

async function fixture(t, overrides = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-adapter-loader-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const artifactPath = path.join(root, 'adapter.bin');
  const bytes = Buffer.from('owned adapter fixture; not executable in this process');
  await fs.writeFile(artifactPath, bytes, { flag: 'wx' });
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const manifest = {
    toolId: 'fixture.read',
    version: '1.0.0',
    adapterId: 'fixture',
    adapterPath: 'adapter.bin',
    adapterDigest: digest,
    inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
    scope: ['fixture-read'],
    risk: 'read',
    approvalExpiresAt: now + 60000,
    costPolicy: 'free_or_owned',
    sandboxProfile: 'strict-no-egress',
    egress: { mode: 'deny' },
    timeoutMs: 5000,
    maxOutputBytes: 4096,
    enabled: true,
    approved: true,
    ...overrides
  };
  manifest.approvalSignature = sign(approvalKeys, approvalPayload(manifest));
  const sandboxHost = {
    async start(request) {
      const attestation = {
        adapterDigest: request.artifactDigest,
        sandboxProfile: request.sandboxProfile,
        sandboxImage: 'sha256:' + 'a'.repeat(64),
        isolationPolicy: 'docker-network-none-readonly-rootfs-cap-drop-all-no-new-privileges-nonroot-v1',
        egressMode: request.network.mode,
        filesystemMode: request.filesystem.mode,
        networkIsolation: true,
        hostVersion: 'test-host-1',
        issuedAt: now,
        expiresAt: now + 60000
      };
      attestation.signature = sign(sandboxKeys, attestationPayload(attestation));
      return {
        attestation,
        async invoke(args) { return { echoed: args.value }; },
        async close() {}
      };
    }
  };
  return { root, manifest, sandboxHost, digest };
}

test('verified loader checks artifact digest and signed approval before sandbox start', async t => {
  const f = await fixture(t);
  const adapter = await loadVerifiedAdapter({
    manifest: f.manifest,
    adapterRoot: f.root,
    approvalPublicKey: publicPem(approvalKeys),
    sandboxPublicKey: publicPem(sandboxKeys),
    sandboxHost: f.sandboxHost,
    now: () => now
  });
  assert.equal(adapter.digest, f.digest);
  assert.equal(adapter.pinned, true);
  assert.equal(adapter.sandboxed, true);
  assert.equal(adapter.egressMode, 'deny');
  assert.deepEqual(await adapter.invoke({ value: 'proof' }), { echoed: 'proof' });
});

test('modified artifact bytes fail before sandbox invocation', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.root, 'adapter.bin'), 'tampered');
  let started = false;
  const sandboxHost = { async start() { started = true; throw new Error('must_not_start'); } };
  await assert.rejects(loadVerifiedAdapter({
    manifest: f.manifest, adapterRoot: f.root,
    approvalPublicKey: publicPem(approvalKeys), sandboxPublicKey: publicPem(sandboxKeys),
    sandboxHost, now: () => now
  }), /digest_mismatch/);
  assert.equal(started, false);
});

test('approval signature, expiry, cost and egress are fail-closed', async t => {
  const f = await fixture(t);
  const cases = [
    { approvalSignature: 'invalid' },
    { approvalExpiresAt: now },
    { costPolicy: 'paid' },
    { egress: { mode: 'allow' } }
  ];
  for (const change of cases) {
    const manifest = { ...f.manifest, ...change };
    await assert.rejects(loadVerifiedAdapter({
      manifest, adapterRoot: f.root,
      approvalPublicKey: publicPem(approvalKeys), sandboxPublicKey: publicPem(sandboxKeys),
      sandboxHost: f.sandboxHost, now: () => now
    }));
  }
});

test('path traversal and missing sandbox host are denied', async t => {
  const f = await fixture(t);
  const traversal = { ...f.manifest, adapterPath: '../escape.bin' };
  traversal.approvalSignature = sign(approvalKeys, approvalPayload(traversal));
  await assert.rejects(loadVerifiedAdapter({
    manifest: traversal, adapterRoot: f.root,
    approvalPublicKey: publicPem(approvalKeys), sandboxPublicKey: publicPem(sandboxKeys),
    sandboxHost: f.sandboxHost, now: () => now
  }), /path_escape/);
  await assert.rejects(loadVerifiedAdapter({
    manifest: f.manifest, adapterRoot: f.root,
    approvalPublicKey: publicPem(approvalKeys), sandboxPublicKey: publicPem(sandboxKeys),
    now: () => now
  }), /sandbox_host_unavailable/);
});

test('invalid signed sandbox attestation closes the session and denies adapter', async t => {
  const f = await fixture(t);
  let closed = false;
  const sandboxHost = {
    async start(request) {
      const attestation = {
        adapterDigest: request.artifactDigest,
        sandboxProfile: request.sandboxProfile,
        egressMode: 'allow',
        filesystemMode: 'read-write',
        networkIsolation: false,
        hostVersion: 'bad-host',
        issuedAt: now,
        expiresAt: now + 60000,
        signature: 'invalid'
      };
      return { attestation, async invoke() {}, async close() { closed = true; } };
    }
  };
  await assert.rejects(loadVerifiedAdapter({
    manifest: f.manifest, adapterRoot: f.root,
    approvalPublicKey: publicPem(approvalKeys), sandboxPublicKey: publicPem(sandboxKeys),
    sandboxHost, now: () => now
  }), /invalid_sandbox_attestation/);
  assert.equal(closed, true);
});
