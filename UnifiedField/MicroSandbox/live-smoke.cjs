'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');
const { runSandboxedWorkerTask } = require('./sandboxed-worker-adapter.cjs');
const crypto = require('node:crypto');
const { createMicroSandboxMetaRouter } = require('../BrowserPlatform/microsandbox-meta-router.cjs');
const { approvalPayload, canonicalJson } = require('../BrowserPlatform/adapter-loader.cjs');

async function runLiveSmoke(options = {}) {
  const image = options.image || process.env.HF_MICROSANDBOX_IMAGE;
  if (!image) throw new Error('HF_MICROSANDBOX_IMAGE must contain the built immutable image ID');
  const repo = path.resolve(options.repo || path.join(__dirname, '..', '..'));
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-hive-ci-'));
  const files = [
    ['AgentHive', 'hive.cjs'], ['AgentHive', 'hive.test.cjs'],
    ['MicroSandbox', 'docker-sandbox.cjs'], ['MicroSandbox', 'docker-sandbox.test.cjs'],
    ['MicroSandbox', 'sandboxed-worker.cjs'], ['MicroSandbox', 'sandboxed-worker-adapter.cjs'],
    ['MicroSandbox', 'sandboxed-worker.test.cjs']
  ];
  try {
    for (const [directory, name] of files) {
      const targetDir = path.join(workspace, 'UnifiedField', directory);
      await fs.mkdir(targetDir, { recursive: true });
      await fs.copyFile(path.join(repo, 'UnifiedField', directory, name), path.join(targetDir, name));
    }
    const fieldCoreDir = path.join(workspace, 'UnifiedField', 'FieldCore');
    await fs.mkdir(fieldCoreDir, { recursive: true });
    for (const name of ['autonomy-core.cjs', 'ternary-policy-engine.cjs', 'deterministic-event-queue.cjs']) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'FieldCore', name), path.join(fieldCoreDir, name));
    }
    const quantumDir = path.join(workspace, 'UnifiedField', 'QuantumLab');
    await fs.mkdir(quantumDir, { recursive: true });
    for (const name of ['sixteen-role-orchestrator.cjs', 'deterministic-agent-fleet.cjs']) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'QuantumLab', name), path.join(quantumDir, name));
    }
    const sandbox = createMicroSandbox({ image });
    const result = await sandbox.run({
      workspace,
      profile: 'node-test',
      paths: [
        'UnifiedField/AgentHive/hive.test.cjs',
        'UnifiedField/MicroSandbox/docker-sandbox.test.cjs',
        'UnifiedField/MicroSandbox/sandboxed-worker.test.cjs'
      ],
      timeoutMs: 120000
    });
    if (!result.passed) throw new Error('microsandbox_live_acceptance_failed:exit=' + result.exitCode + ':stderr=' + String(result.stderr || '').slice(0, 1200));
    const worker = await runSandboxedWorkerTask({
      image,
      task: { schema: 'heavenzfire.worker-task.v1', taskId: 'live-smoke-001', handler: 'sha256.v1', seed: 'heavenzfire-live-smoke', iterations: 128 },
      timeoutMs: 30000
    });

    // Exercise the signed adapter-loader -> real Docker MicroSandbox bridge.
    const adapterRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-adapter-live-smoke-'));
    let router;
    try {
      const adapterBytes = Buffer.from("module.exports = { async invoke(args) { return { echo: args.value, worker: 'microsandbox-live' }; } };\n");
      await fs.writeFile(path.join(adapterRoot, 'adapter.cjs'), adapterBytes, { flag: 'wx', mode: 0o444 });
      const adapterDigest = require('node:crypto').createHash('sha256').update(adapterBytes).digest('hex');
      const approvalKeys = crypto.generateKeyPairSync('ed25519');
      const sandboxKeys = crypto.generateKeyPairSync('ed25519');
      const manifest = {
        toolId: 'live-smoke.echo',
        version: '1.0.0',
        adapterId: 'live-smoke-adapter',
        adapterPath: 'adapter.cjs',
        adapterDigest,
        inputSchema: {
          type: 'object',
          properties: { value: { type: 'string' } },
          required: ['value'],
          additionalProperties: false
        },
        scope: ['live-smoke'],
        risk: 'read',
        approvalExpiresAt: Date.now() + 60000,
        costPolicy: 'free_or_owned',
        sandboxProfile: 'microsandbox-node-worker-v1',
        egress: { mode: 'deny' },
        timeoutMs: 30000,
        maxOutputBytes: 64 * 1024,
        enabled: true,
        approved: true
      };
      manifest.approvalSignature = crypto.sign(
        null, Buffer.from(canonicalJson(approvalPayload(manifest))), approvalKeys.privateKey
      ).toString('base64url');
      router = await createMicroSandboxMetaRouter({
        manifests: [manifest],
        adapterRoot,
        approvalPublicKey: approvalKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
        sandboxPublicKey: sandboxKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
        sandboxSigningPrivateKey: sandboxKeys.privateKey,
        image
      });
      const adapterResult = await router.invokeTool({
        toolId: manifest.toolId,
        arguments: { value: 'signed-adapter-live' }
      });
      if (!adapterResult || adapterResult.echo !== 'signed-adapter-live' || adapterResult.worker !== 'microsandbox-live') {
        throw new Error('signed_adapter_live_result_mismatch');
      }
      return Object.freeze({
        schema: 'heavenzfire.microsandbox-live-acceptance.v1',
        sandbox: result,
        workerTaskId: worker.taskId,
        workerOutputSha256: worker.outputSha256,
        workerIsolation: worker.isolation,
        workerPassed: worker.status === 'completed',
        signedAdapterToolId: manifest.toolId,
        signedAdapterDigest: adapterDigest,
        signedAdapterResult: adapterResult
      });
    } finally {
      if (router) await router.close();
      await fs.rm(adapterRoot, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
}

async function main() {
  const result = await runLiveSmoke();
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write('MICROSANDBOX_LIVE_FAILED=' + String(error.message || error) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { runLiveSmoke };
