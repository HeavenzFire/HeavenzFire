#!/usr/bin/env node
'use strict';
const { execFileSync } = require('node:child_process');

const OWNER = 'HeavenzFire';
const TARGETS = [
  'heavenzfire-inference-whisper',
  'heavenzfire-inference-embeddings',
  'heavenzfire-inference-ollama',
  'heavenzfire-inference-llama-cpp',
  'heavenzfire-inference-openai-compat',
  'heavenzfire-brain-samples-gpt',
  'heavenzfire-brain-samples-gemini',
  'heavenzfire-brain-samples-muse'
];
const apply = process.argv.includes('--apply');
const dryRun = !apply;

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function repoVisibility(fullName) {
  try {
    return gh(['repo', 'view', fullName, '--json', 'visibility', '--jq', '.visibility']).toLowerCase();
  } catch {
    return null;
  }
}
function main() {
  gh(['--version']);
  gh(['auth', 'status']);
  const report = [];
  for (const name of TARGETS) {
    const fullName = OWNER + '/' + name;
    const visibility = repoVisibility(fullName);
    if (visibility === 'private') {
      report.push({ repository: fullName, status: 'EXISTS_PRIVATE', changed: false });
      continue;
    }
    if (visibility !== null) {
      throw new Error('Refusing to change existing non-private repository: ' + fullName);
    }
    if (dryRun) {
      report.push({ repository: fullName, status: 'WOULD_CREATE_PRIVATE', changed: false });
      continue;
    }
    gh(['repo', 'create', fullName, '--private', '--add-readme',
      '--description', 'HeavenzFire InferenceMesh isolated adapter and evidence repository']);
    const createdVisibility = repoVisibility(fullName);
    if (createdVisibility !== 'private') {
      throw new Error('Private visibility verification failed: ' + fullName);
    }
    report.push({ repository: fullName, status: 'CREATED_PRIVATE', changed: true });
  }
  process.stdout.write(JSON.stringify({
    schema: 'heavenzfire.inferencemesh.provisioning-result.v1',
    mode: dryRun ? 'DRY_RUN' : 'APPLY',
    repositories: report,
    repositoryPulls: 0,
    modelPulls: 0,
    spendUsd: 0
  }, null, 2) + '\n');
}
try { main(); } catch (error) {
  process.stderr.write(String(error.message || error) + '\n');
  process.exitCode = 1;
}
