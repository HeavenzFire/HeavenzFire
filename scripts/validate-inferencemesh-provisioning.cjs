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
const targets = manifest.repositories.filter(item => item.status === 'existing-private-repository-verified-adapter-license-pending');
const actual = targets.map(item => item.name).sort();
const errors = [];
if (manifest.owner !== 'HeavenzFire') errors.push('owner_mismatch');
if (manifest.connectorRepositoryCreationSupported !== false) errors.push('repository_creation_capability_must_remain_explicit');
if (manifest.executionPerformed !== false) errors.push('provisioning_execution_must_not_be_claimed');
if (targets.length !== 8 || actual.some((name, index) => name !== expected[index])) errors.push('canonical_eight_private_targets_mismatch');
if (new Set(actual).size !== actual.length) errors.push('duplicate_private_repository_targets');
for (const item of targets) {
  if (item.visibility !== 'private' || item.repositoryVisibilityVerified !== true ||
      item.existingRepo !== manifest.owner + '/' + item.name) errors.push('private_repository_visibility_not_verified:' + item.name);
  const pullRequestRecorded = typeof item.adapterPullRequest === 'string' &&
    new RegExp('^https://github\\.com/' + manifest.owner + '/' + item.name + '/pull/[0-9]+
  const license = item.licenseRequirements;
  if (!license || license.status !== 'PENDING_EVIDENCE' ||
      typeof license.catalogSourceLicenseClaim !== 'string' ||
      !['per-model', 'provider-terms'].includes(license.modelLicenseClass) ||
      typeof license.modelLicenseEvidenceStatus !== 'string' ||
      !license.modelLicenseEvidenceStatus.startsWith('PENDING_') ||
      !['PENDING_REVIEW', 'NOT_APPLICABLE'].includes(license.sourceLicenseEvidenceStatus) ||
      !Array.isArray(license.requiredEvidence) || license.requiredEvidence.length === 0 ||
      license.modelWeightsPulled !== false || license.modelWeightsVendored !== false) {
    errors.push('license_requirements_incomplete:' + item.name);
  }
}
const result = {
  schema: 'heavenzfire.inferencemesh.provisioning-validation.v1',
  status: errors.length ? 'BLOCKED' : 'GAP',
  targetCount: targets.length,
  targets: actual,
  creationAvailable: false,
  repositoriesAlreadyExist: targets.filter(item => item.repositoryVisibilityVerified === true).length,
  adapterPullRequestsOpen: targets.filter(item => item.adapterStatus === 'implemented-pr-open').length,\n  adapterPullRequestsMerged: targets.filter(item => item.adapterStatus === 'implemented-merged-to-hardbake-branch').length,\n  adaptersMergedToMain: 0,
  executionPerformed: false,
  repositoryPulls: 0,
  modelPulls: 0,
  spendUsd: 0,
  licenseAttestationsPending: targets.filter(item => item.licenseRequirements && item.licenseRequirements.status === 'PENDING_EVIDENCE').length,
  errors
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length) process.exitCode = 1;
).test(item.adapterPullRequest);
  const adapterMergedToHardbake = item.adapterStatus === 'implemented-merged-to-hardbake-branch' &&
    item.adapterBranch === 'hardbake/adapter-license-integration-20261229' &&
    /^[a-f0-9]{40}$/.test(item.adapterMergeCommitSha || '');
  const adapterPullRequestOpen = item.adapterStatus === 'implemented-pr-open';
  if (!pullRequestRecorded || (!adapterMergedToHardbake && !adapterPullRequestOpen)) {
    errors.push('adapter_branch_or_pull_request_status_invalid:' + item.name);
  }
  const license = item.licenseRequirements;
  if (!license || license.status !== 'PENDING_EVIDENCE' ||
      typeof license.catalogSourceLicenseClaim !== 'string' ||
      !['per-model', 'provider-terms'].includes(license.modelLicenseClass) ||
      typeof license.modelLicenseEvidenceStatus !== 'string' ||
      !license.modelLicenseEvidenceStatus.startsWith('PENDING_') ||
      !['PENDING_REVIEW', 'NOT_APPLICABLE'].includes(license.sourceLicenseEvidenceStatus) ||
      !Array.isArray(license.requiredEvidence) || license.requiredEvidence.length === 0 ||
      license.modelWeightsPulled !== false || license.modelWeightsVendored !== false) {
    errors.push('license_requirements_incomplete:' + item.name);
  }
}
const result = {
  schema: 'heavenzfire.inferencemesh.provisioning-validation.v1',
  status: errors.length ? 'BLOCKED' : 'GAP',
  targetCount: targets.length,
  targets: actual,
  creationAvailable: false,
  repositoriesAlreadyExist: targets.filter(item => item.repositoryVisibilityVerified === true).length,
  adapterPullRequestsOpen: targets.filter(item => item.adapterStatus === 'implemented-pr-open').length,
  executionPerformed: false,
  repositoryPulls: 0,
  modelPulls: 0,
  spendUsd: 0,
  licenseAttestationsPending: targets.filter(item => item.licenseRequirements && item.licenseRequirements.status === 'PENDING_EVIDENCE').length,
  errors
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length) process.exitCode = 1;
