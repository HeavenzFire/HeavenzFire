'use strict';

const path = require('node:path');
const { createMicroSandbox } = require('./docker-sandbox.cjs');

async function main() {
  const image = process.env.HF_MICROSANDBOX_IMAGE;
  if (!image) throw new Error('HF_MICROSANDBOX_IMAGE must contain the built immutable image ID');
  const workspace = path.resolve(__dirname, '..', '..');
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
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (!result.passed) throw new Error('microsandbox_live_acceptance_failed');
}

main().catch(error => {
  process.stderr.write('MICROSANDBOX_LIVE_FAILED=' + String(error.message || error) + '\n');
  process.exitCode = 1;
});
