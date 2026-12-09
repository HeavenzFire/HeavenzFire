'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');

async function main() {
  const image = process.env.HF_MICROSANDBOX_IMAGE;
  if (!image) throw new Error('HF_MICROSANDBOX_IMAGE must contain the built immutable image ID');
  const repo = path.resolve(__dirname, '..', '..');
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-hive-ci-'));
  const files = [
    ['AgentHive', 'hive.cjs'],
    ['AgentHive', 'hive.test.cjs'],
    ['MicroSandbox', 'docker-sandbox.cjs'],
    ['MicroSandbox', 'docker-sandbox.test.cjs']
  ];
  try {
    for (const [directory, name] of files) {
      const targetDir = path.join(workspace, 'UnifiedField', directory);
      await fs.mkdir(targetDir, { recursive: true });
      await fs.copyFile(path.join(repo, 'UnifiedField', directory, name), path.join(targetDir, name));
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
        'UnifiedField/MicroSandbox/docker-sandbox.test.cjs'
      ],
      timeoutMs: 120000
    });
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
    if (!result.passed) throw new Error('microsandbox_live_acceptance_failed');
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
}

main().catch(error => {
  process.stderr.write('MICROSANDBOX_LIVE_FAILED=' + String(error.message || error) + '\\n');
  process.exitCode = 1;
});
