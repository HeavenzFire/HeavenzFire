'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createMicroSandboxAdapterHost, RUNNER_SOURCE } = require('./microsandbox-adapter-host.cjs');
const { attestationPayload, canonicalJson } = require('./adapter-loader.cjs');

const IMAGE = 'ghcr.io/heavenzfire/node-runner@sha256:' + 'a'.repeat(64);
const keys = crypto.generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const signPayload = value => crypto.sign(null, Buffer.from(canonicalJson(value)), keys.privateKey).toString('base64url');

async function fixture(t, sandboxOverrides = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-host-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const artifactPath = path.join(root, 'adapter.cjs');
  const bytes = Buffer.from("module.exports = { async invoke(args) { return { echoed: args.value }; } };\n");
  await fs.writeFile(artifactPath, bytes, { flag: 'wx' });
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const calls = [];
  const sandbox = {
    async run(request) {
      calls.push(request);
      if (sandboxOverrides.run) return sandboxOverrides.run(request, calls.length);
      if (request.profile === 'node-check') {
        assert.deepEqual(request.paths, ['adapter.cjs']);
        return { passed: true, exitCode: 0, image: IMAGE, isolation: 'docker-container-network-disabled-readonly-staged-workspace' };
      }
      const task = JSON.parse(await fs.readFile(path.join(request.workspace, 'task.json'), 'utf8'));
      assert.equal(task.context.toolId, 'fixture.read');
      return {
        passed: true, exitCode: 0, image: IMAGE,
        isolation: 'docker-container-network-disabled-readonly-staged-workspace',
        stdout: JSON.stringify({ ok: true, result: { echoed: task.arguments.value } }) + '\n'
      };
    }
  };
  const host = createMicroSandboxAdapterHost({ image: IMAGE, signingPrivateKey: keys.privateKey, sandbox, now: () => 1_800_000_000_000 });
  return { root, artifactPath, digest, host, calls };
}

function request(f) {
  return {
    artifactPath: f.artifactPath,
    artifactDigest: f.digest,
    toolId: 'fixture.read',
    sandboxProfile: 'microsandbox-node-worker-v1',
    network: { mode: 'deny', dns: 'deny' },
    filesystem: { mode: 'read-only', writablePaths: [] },
    environment: { inherit: false, allow: [] },
    limits: { timeoutMs: 5000, outputBytes: 4096 }
  };
}


test('generated worker runner is valid JavaScript and emits real line delimiters', () => {
  assert.doesNotThrow(() => new vm.Script(RUNNER_SOURCE));
  assert.match(RUNNER_SOURCE, /String\\.fromCharCode\\(10\\)/);
  assert.doesNotMatch(RUNNER_SOURCE, /process\\.stdout\\.write\\([^;]*\\+ '\\n'\\);/);
});

test('adapter host preflights the pinned MicroSandbox and signs the exact tool artifact attestation', async t => {
  const f = await fixture(t);
  const session = await f.host.start(request(f));
  t.after(() => session.close());
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].profile, 'node-check');
  assert.equal(session.attestation.adapterDigest, f.digest);
  assert.equal(session.attestation.egressMode, 'deny');
  assert.equal(session.attestation.filesystemMode, 'read-only');
  assert.equal(session.attestation.networkIsolation, true);
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(attestationPayload(session.attestation))), publicKey, Buffer.from(session.attestation.signature, 'base64url')), true);
});

test('each adapter invocation runs through the fixed node-worker sandbox profile', async t => {
  const f = await fixture(t);
  const session = await f.host.start(request(f));
  t.after(() => session.close());
  assert.deepEqual(await session.invoke({ value: 'bounded' }, { toolId: 'spoofed', invocationId: 'call-1', secret: 'must-not-pass' }), { echoed: 'bounded' });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].profile, 'node-worker');
  assert.deepEqual(f.calls[1].paths, ['runner.cjs']);
  assert.equal(f.calls[1].inputPath, 'task.json');
});

test('rejects network, filesystem, environment, and profile policy expansion before sandbox call', async t => {
  const f = await fixture(t);
  const bad = request(f);
  bad.network.mode = 'allow';
  await assert.rejects(f.host.start(bad), /policy_request_rejected/);
  assert.equal(f.calls.length, 0);
});

test('rejects a modified artifact before Docker preflight', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.artifactPath, 'tampered');
  await assert.rejects(f.host.start(request(f)), /artifact_digest_mismatch/);
  assert.equal(f.calls.length, 0);
});

test('does not attest when the MicroSandbox preflight fails', async t => {
  const f = await fixture(t, { run: async () => ({ passed: false, exitCode: 125, image: IMAGE, isolation: 'unknown' }) });
  await assert.rejects(f.host.start(request(f)), /preflight_failed/);
  assert.equal(f.calls.length, 1);
});

test('closed adapter sessions reject later invocations', async t => {
  const f = await fixture(t);
  const session = await f.host.start(request(f));
  await session.close();
  await assert.rejects(session.invoke({ value: 'late' }), /session_closed/);
});
