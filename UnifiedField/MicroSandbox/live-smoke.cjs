'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');
const { runSandboxedWorkerTask } = require('./sandboxed-worker-adapter.cjs');

async function runLiveSmoke(options = {}) {
  const image = options.image || process.env.HF_MICROSANDBOX_IMAGE;
  if (!image) throw new Error('HF_MICROSANDBOX_IMAGE must contain the built immutable image ID');
  const repo = path.resolve(options.repo || path.join(__dirname, '..', '..'));
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-hive-ci-'));
  const files = [
    ['AgentHive', 'hive.cjs'], ['AgentHive', 'hive.test.cjs'], ['AgentHive', 'cloud-hive-runner.cjs'],
    ['MicroSandbox', 'live-smoke.cjs'], ['MicroSandbox', 'docker-sandbox.cjs'], ['MicroSandbox', 'docker-sandbox.test.cjs'],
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
    for (const name of ['agent-role-registry.cjs', 'autonomy-core.cjs', 'ternary-policy-engine.cjs', 'deterministic-event-queue.cjs']) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'FieldCore', name), path.join(fieldCoreDir, name));
    }
    const quantumDir = path.join(workspace, 'UnifiedField', 'QuantumLab');
    await fs.mkdir(quantumDir, { recursive: true });
    for (const name of ['sixteen-role-orchestrator.cjs', 'agent-brain-registry.cjs', 'deterministic-agent-fleet.cjs']) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'QuantumLab', name), path.join(quantumDir, name));
    }
    const peerLinkDir = path.join(workspace, 'UnifiedField', 'PeerLink');
    await fs.mkdir(peerLinkDir, { recursive: true });
    await fs.copyFile(path.join(repo, 'UnifiedField', 'PeerLink', 'peerlink-client.cjs'), path.join(peerLinkDir, 'peerlink-client.cjs'));
    const egressDir = path.join(workspace, 'UnifiedField', 'EgressGateway');
    await fs.mkdir(egressDir, { recursive: true });
    await fs.copyFile(path.join(repo, 'UnifiedField', 'EgressGateway', 'strict-local-policy.cjs'), path.join(egressDir, 'strict-local-policy.cjs'));
    const identityDir = path.join(workspace, 'src', 'identity');
    await fs.mkdir(identityDir, { recursive: true });
    await fs.copyFile(path.join(repo, 'src', 'identity', 'deployment-provider.cjs'), path.join(identityDir, 'deployment-provider.cjs'));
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
    return Object.freeze({ schema: 'heavenzfire.microsandbox-live-acceptance.v1', sandbox: result,
      workerTaskId: worker.taskId, workerOutputSha256: worker.outputSha256,
      workerIsolation: worker.isolation, workerPassed: worker.status === 'completed' });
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
