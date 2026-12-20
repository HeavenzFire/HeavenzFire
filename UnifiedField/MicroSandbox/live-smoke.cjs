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
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-live-'));
  const files = ['docker-sandbox.cjs', 'docker-sandbox.test.cjs', 'sandboxed-worker.cjs',
    'sandboxed-worker-adapter.cjs', 'sandboxed-worker.test.cjs'];
  try {
    const targetDir = path.join(workspace, 'UnifiedField', 'MicroSandbox');
    await fs.mkdir(targetDir, { recursive: true });
    for (const name of files) {
      await fs.copyFile(path.join(repo, 'UnifiedField', 'MicroSandbox', name), path.join(targetDir, name));
    }
    const sandbox = createMicroSandbox({ image });
    const tests = await sandbox.run({
      workspace,
      profile: 'node-test',
      paths: ['UnifiedField/MicroSandbox/docker-sandbox.test.cjs',
        'UnifiedField/MicroSandbox/sandboxed-worker.test.cjs'],
      timeoutMs: 120000
    });
    if (!tests.passed) throw new Error('microsandbox_live_tests_failed:exit=' + tests.exitCode + ':' + String(tests.stderr || '').slice(0, 1000));

    const timeoutTestPath = path.join(targetDir, 'timeout.test.cjs');
    await fs.writeFile(timeoutTestPath,
      "const test = require('node:test'); setInterval(() => {}, 1000); test('must be terminated by the host timeout', async () => new Promise(() => {}));\n",
      { mode: 0o444, flag: 'wx' });
    const timeout = await sandbox.run({
      workspace,
      profile: 'node-test',
      paths: ['UnifiedField/MicroSandbox/timeout.test.cjs'],
      timeoutMs: 1000
    });
    if (timeout.exitCode !== 124 || timeout.cleanup !== 'removed' || timeout.passed) {
      throw new Error('microsandbox_timeout_cleanup_failed:exit=' + timeout.exitCode + ':cleanup=' + timeout.cleanup);
    }

    const worker = await runSandboxedWorkerTask({
      image,
      task: { schema: 'heavenzfire.worker-task.v1', taskId: 'live-smoke-001',
        handler: 'sha256.v1', seed: 'heavenzfire-live-smoke', iterations: 128 },
      timeoutMs: 30000
    });
    return Object.freeze({
      schema: 'heavenzfire.microsandbox-live-acceptance.v1',
      image, testExitCode: tests.exitCode, testsPassed: tests.passed,
      timeoutExitCode: timeout.exitCode, timeoutCleanup: timeout.cleanup,
      workerTaskId: worker.taskId, workerOutputSha256: worker.outputSha256,
      workerIsolation: worker.isolation, workerPassed: worker.status === 'completed'
    });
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
