#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../UnifiedField/InferenceMesh/private-repo-provisioning.json');
const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
const expected = [
  'hf-inference-embeddings',
  'hf-inference-llama-cpp',
  'hf-inference-ollama',
  'hf-inference-openai-compat',
  'hf-inference-supplied-gemini',
  'hf-inference-supplied-gpt',
  'hf-inference-supplied-muse',
  'hf-inference-whisper'
].sort();
const targets = manifest.repositories.filter(item => expected.includes(item.name));
const actual = targets.map(item => item.name).sort();
const errors = [];
if (manifest.owner !== 'HeavenzFire') errors.push('owner_mismatch');
if (manifest.connectorRepositoryCreationSupported !== false) errors.push('repository_creation_capability_must_remain_explicit');
if (manifest.executionPerformed !== false) errors.push('provisioning_execution_must_not_be_claimed');
if (actual.length !== 8 || actual.some((name, index) => name !== expected[index])) errors.push('verified_eight_private_targets_mismatch');
if (targets.some(item => item.visibility !== 'private' || item.visibilityVerified !== true)) errors.push('target_private_visibility_not_verified');
if (targets.some(item => item.status !== 'existing-private-adapter-branch-committed' || item.adapterBranch !== 'hardbake/adapters-license-20261229')) errors.push('adapter_branch_not_committed');
for (const item of pending) {
  const license = item.licenseRequirements;
  if (!license || license.status !== 'PENDING_EVIDENCE' ||
      typeof license.catalogSourceLicenseClaim !== 'string' ||
      !['per-model', 'provider-terms'].includes(license.modelLicenseClass) ||
      typeof license.modelLicenseEvidenceStatus !== 'string' ||
      !license.modelLicenseEvidenceStatus.startsWith('PENDING_') ||
      !Array.isArray(license.requiredEvidence) || license.requiredEvidence.length === 0 ||
      license.modelWeightsPulled !== false || license.modelWeightsVendored !== false) {
    errors.push('license_requirements_incomplete:' + item.name);
  }
}
const result = {
  schema: 'heavenzfire.inferencemesh.provisioning-validation.v1',
  status: errors.length ? 'BLOCKED' : 'GAP',
  targetCount: pending.length,
  targets: actual,
  privateVerifiedCount: targets.filter(item => item.visibility === 'private' && item.visibilityVerified === true).length,
  adapterMergePending: targets.filter(item => item.mergeStatus === 'PENDING').length,
  creationAvailable: false,
  executionPerformed: false,
  repositoryPulls: 0,
  modelPulls: 0,
  spendUsd: 0,
  licenseAttestationsPending: pending.filter(item => item.licenseRequirements && item.licenseRequirements.status === 'PENDING_EVIDENCE').length,
  errors
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length) process.exitCode = 1;
