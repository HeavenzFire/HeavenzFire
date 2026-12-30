#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../UnifiedField/InferenceMesh/private-repo-provisioning.json');
const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
const expected = [
  'hf-inference-whisper',
  'hf-inference-embeddings',
  'hf-inference-ollama',
  'hf-inference-llama-cpp',
  'hf-inference-openai-compat',
  'hf-inference-supplied-gpt',
  'hf-inference-supplied-gemini',
  'hf-inference-supplied-muse'
].sort();
const pending = manifest.repositories.filter(item => expected.includes(item.name));
const actual = pending.map(item => item.name).sort();
const errors = [];
if (manifest.owner !== 'HeavenzFire') errors.push('owner_mismatch');
if (manifest.connectorRepositoryCreationSupported !== false) errors.push('repository_creation_capability_must_remain_explicit');
if (manifest.executionPerformed !== false) errors.push('provisioning_execution_must_not_be_claimed');
if (actual.length !== 8 || actual.some((name, index) => name !== expected[index])) errors.push('canonical_eight_private_targets_mismatch');
if (pending.some(item => item.visibility !== 'private' || item.repositoryVisibilityVerified !== true)) errors.push('verified_private_repository_visibility_required');
if (pending.some(item => item.status !== 'existing-private-repository-verified-adapter-license-pending')) errors.push('repository_status_must_match_verified_private_reality');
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
  creationAvailable: false,
  executionPerformed: false,
  repositoriesExistingPrivate: pending.filter(item => item.visibility === 'private' && item.repositoryVisibilityVerified === true).length,
  adapterImplementationsVerified: pending.filter(item => item.adapterStatus === 'VERIFIED').length,
  adapterLicenseFilesVerified: pending.filter(item => item.licenseRequirements && item.licenseRequirements.adapterLicenseFileStatus === 'VERIFIED').length,
  repositoryPulls: 0,
  modelPulls: 0,
  spendUsd: 0,
  licenseAttestationsPending: pending.filter(item => item.licenseRequirements && item.licenseRequirements.status === 'PENDING_EVIDENCE').length,
  errors
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length) process.exitCode = 1;
