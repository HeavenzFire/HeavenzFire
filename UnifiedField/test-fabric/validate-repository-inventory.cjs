'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SNAPSHOT = path.join(ROOT, 'unified-field-repository-inventory.snapshot.json');
const DEFAULT_REGISTRY = path.join(ROOT, 'unified-field-repository-registry.json');

function isRepositoryIdentity(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split('/');
  return parts.length === 2 && /^[A-Za-z0-9_.-]{1,100}$/.test(parts[0]) && /^[A-Za-z0-9_.-]{1,100}$/.test(parts[1]);
}

function validateRepositoryInventory(snapshot, registry) {
  const errors = [];
  const repositories = snapshot && snapshot.repositories;
  const components = registry && registry.components;

  if (snapshot?.schema !== 'heavenzfire.unified-field.inventory-snapshot.v1') {
    errors.push('inventory snapshot schema is missing or unsupported');
  }
  if (!Array.isArray(repositories)) errors.push('inventory repositories must be an array');
  if (!Array.isArray(snapshot?.pagination?.pageCounts)) errors.push('pagination pageCounts must be an array');
  if (Array.isArray(repositories) && Array.isArray(snapshot?.pagination?.pageCounts)) {
    const names = repositories.map(item => item?.repository);
    if (names.some(name => !isRepositoryIdentity(name))) {
      errors.push('every inventory row must have an owner/repository name');
    }
    if (new Set(names.filter(name => typeof name === 'string').map(name => name.toLowerCase())).size !== names.length) errors.push('inventory contains duplicate repository names');

    const allowedProvenance = new Set(['not_reviewed', 'reviewed', 'blocked']);
    const allowedLicense = new Set(['not_reviewed', 'reviewed', 'blocked']);
    const allowedTests = new Set(['not_run', 'passed', 'failed', 'blocked']);
    for (const item of repositories) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push('inventory row must be an object');
        continue;
      }
      const review = item.review;
      if (!review || typeof review !== 'object' || Array.isArray(review)) {
        errors.push('repository ' + item.repository + ' has no explicit provenance/license/test review state');
        continue;
      }
      const validTimestamp = typeof review.reviewedAt === 'string' &&
        Number.isFinite(Date.parse(review.reviewedAt));
      const validImmutableEvidence = entries => Array.isArray(entries) && entries.length > 0 &&
        entries.every(entry => entry && typeof entry === 'object' && !Array.isArray(entry) &&
          typeof entry.ref === 'string' && entry.ref.trim() &&
          typeof entry.commitSha === 'string' && /^[a-f0-9]{40}$/i.test(entry.commitSha) &&
          typeof entry.note === 'string' && entry.note.trim());
      if (!allowedProvenance.has(review.provenanceStatus) ||
          !Array.isArray(review.provenanceEvidence)) {
        errors.push('repository ' + item.repository + ' has invalid provenance review state');
      } else if (review.provenanceStatus === 'not_reviewed') {
        if (review.provenanceEvidence.length !== 0 || review.reviewedAt !== null) {
          errors.push('unreviewed provenance for ' + item.repository + ' must not claim evidence or reviewedAt');
        }
      } else if (!validImmutableEvidence(review.provenanceEvidence) || !validTimestamp) {
        errors.push('reviewed or blocked provenance for ' + item.repository + ' requires immutable evidence and reviewedAt');
      }
      if (!allowedLicense.has(review.licenseStatus) ||
          !Array.isArray(review.licenseEvidence)) {
        errors.push('repository ' + item.repository + ' has invalid license review state');
      } else if (review.licenseStatus === 'not_reviewed') {
        if (review.licenseEvidence.length !== 0 || review.reviewedAt !== null) {
          errors.push('unreviewed license for ' + item.repository + ' must not claim evidence or reviewedAt');
        }
      } else if (!validImmutableEvidence(review.licenseEvidence) || !validTimestamp) {
        errors.push('reviewed or blocked license for ' + item.repository + ' requires immutable evidence and reviewedAt');
      }
      if (!allowedTests.has(review.testStatus) || !Array.isArray(review.testEvidence)) {
        errors.push('repository ' + item.repository + ' has invalid test review state');
      } else if (review.testStatus === 'not_run') {
        if (review.testEvidence.length !== 0 || review.reviewedAt !== null) {
          errors.push('not-run tests for ' + item.repository + ' must not claim evidence or reviewedAt');
        }
      } else if (!validImmutableEvidence(review.testEvidence) || !validTimestamp ||
          !review.testEvidence.every(entry =>
            typeof entry.command === 'string' && entry.command.trim() &&
            typeof entry.result === 'string' && entry.result.trim())) {
        errors.push('executed tests for ' + item.repository + ' require immutable commit-bound evidence, command, result, and reviewedAt');
      }
    }
    if (snapshot.pagination.uniqueRepositoryCount !== repositories.length) {
      errors.push('uniqueRepositoryCount does not match repository rows');
    }
    if (snapshot.pagination.duplicateCount !== 0) {
      errors.push('inventory snapshot reports duplicate rows');
    }
    if (Number.isInteger(snapshot.pagination.rawResultCount) && Number.isInteger(snapshot.pagination.uniqueRepositoryCount) && Number.isInteger(snapshot.pagination.duplicateCount) &&
        snapshot.pagination.rawResultCount !== snapshot.pagination.uniqueRepositoryCount + snapshot.pagination.duplicateCount) {
      errors.push('rawResultCount does not equal uniqueRepositoryCount plus duplicateCount');
    }
    const pageCounts = snapshot.pagination.pageCounts;
    if (pageCounts.some(count => !Number.isInteger(count) || count < 0)) {
      errors.push('every pagination page count must be a nonnegative integer');
    }
    const pageTotal = pageCounts.every(count => Number.isInteger(count) && count >= 0)
      ? pageCounts.reduce((sum, count) => sum + count, 0) : null;
    if (pageTotal !== null && pageTotal !== snapshot.pagination.rawResultCount) {
      errors.push('page counts do not reconcile to rawResultCount');
    }
  }

  if (registry?.schema !== 'heavenzfire.unified-field.repository-registry.v1') {
    errors.push('repository registry schema is missing or unsupported');
  }
  if (!Array.isArray(components)) errors.push('registry components must be an array');
  if (Array.isArray(components)) {
    const ids = components.map(item => item?.id);
    if (ids.some(id => typeof id !== 'string' || !id)) {
      errors.push('every registry component must have an id');
    }
    if (new Set(ids).size !== ids.length) errors.push('registry contains duplicate component ids');
    for (const component of components) {
      if (!component || typeof component !== 'object' || Array.isArray(component)) {
        errors.push('registry component must be an object');
        continue;
      }
      if (!isRepositoryIdentity(component.repository)) {
        errors.push('component ' + component.id + ' has no owner/repository identity');
      }
      if (typeof component.status !== 'string' || !component.status) {
        errors.push('component ' + component.id + ' has no explicit status');
      }
      if (component.status === 'verified' &&
          (typeof component.evidence !== 'string' || !component.evidence.trim())) {
        errors.push('verified component ' + component.id + ' has no evidence description');
      }

      const groupId = component.repositoryGroupId;
      if (typeof groupId !== 'string' || !/^repo-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(groupId)) {
        errors.push('component ' + component.id + ' has no valid repositoryGroupId');
      }
      const accountability = component.accountability;
      if (!accountability || typeof accountability !== 'object' || Array.isArray(accountability)) {
        errors.push('component ' + component.id + ' has no accountability record');
      } else {
        if (accountability.ownershipStatus === 'unassigned') {
          if (accountability.accountableOwner !== null || accountability.ownershipEvidence !== null) {
            errors.push('unassigned component ' + component.id + ' must not claim an owner or ownership evidence');
          }
        } else if (accountability.ownershipStatus === 'assigned') {
          if (typeof accountability.accountableOwner !== 'string' || !accountability.accountableOwner.trim() ||
              typeof accountability.ownershipEvidence !== 'string' || !accountability.ownershipEvidence.trim()) {
            errors.push('assigned component ' + component.id + ' requires owner and ownership evidence');
          }
        } else {
          errors.push('component ' + component.id + ' has an unsupported ownershipStatus');
        }
        if (typeof accountability.inventorySteward !== 'string' || !accountability.inventorySteward.trim()) {
          errors.push('component ' + component.id + ' has no inventory steward');
        }
      }
      if (!['single_component_record_for_repository', 'same_repository_distinct_component_record'].includes(component.repositoryRelationship)) {
        errors.push('component ' + component.id + ' has no valid repositoryRelationship');
      }
    }
  }

  if (Array.isArray(components)) {
    const groupByRepository = new Map();
    const repositoryByGroup = new Map();
    for (const component of components) {
      if (!component || typeof component !== 'object' || Array.isArray(component) || !isRepositoryIdentity(component.repository)) continue;
      const repositoryKey = component.repository.toLowerCase();
      const groupId = component.repositoryGroupId;
      if (typeof groupId !== 'string') continue;
      if (groupByRepository.has(repositoryKey) && groupByRepository.get(repositoryKey) !== groupId) {
        errors.push('repository ' + component.repository + ' has inconsistent repositoryGroupId values');
      } else {
        groupByRepository.set(repositoryKey, groupId);
      }
      if (repositoryByGroup.has(groupId) && repositoryByGroup.get(groupId) !== repositoryKey) {
        errors.push('repositoryGroupId ' + groupId + ' is shared by different repositories');
      } else {
        repositoryByGroup.set(groupId, repositoryKey);
      }
    }
    const componentCountsByRepository = new Map();
    for (const component of components) {
      if (!component || typeof component !== 'object' || Array.isArray(component) || !isRepositoryIdentity(component.repository)) continue;
      const key = component.repository.toLowerCase();
      componentCountsByRepository.set(key, (componentCountsByRepository.get(key) || 0) + 1);
    }
    for (const component of components) {
      if (!component || typeof component !== 'object' || Array.isArray(component) || !isRepositoryIdentity(component.repository)) continue;
      const expectedRelationship = componentCountsByRepository.get(component.repository.toLowerCase()) > 1
        ? 'same_repository_distinct_component_record'
        : 'single_component_record_for_repository';
      if (component.repositoryRelationship !== expectedRelationship) {
        errors.push('component ' + component.id + ' has incorrect repositoryRelationship for its repository group');
      }
    }
  }

  const unreviewed = Array.isArray(repositories)
    ? repositories.filter(item => item?.status === 'discovered_unreviewed').length
    : 0;

  return {
    ok: errors.length === 0,
    errors,
    scope: snapshot?.completeness || 'unknown',
    repositoriesObserved: Array.isArray(repositories) ? repositories.length : 0,
    registryComponents: Array.isArray(components) ? components.length : 0,
    discoveredUnreviewed: unreviewed,
    provenanceUnreviewed: Array.isArray(repositories) ? repositories.filter(item => item?.review?.provenanceStatus === 'not_reviewed').length : 0,
    licensesUnreviewed: Array.isArray(repositories) ? repositories.filter(item => item?.review?.licenseStatus === 'not_reviewed').length : 0,
    testsNotRun: Array.isArray(repositories) ? repositories.filter(item => item?.review?.testStatus === 'not_run').length : 0,
    externalRepositoryCodeExecution: false,
    note: 'Inventory integrity validation only. It does not inspect source code, approve licenses, or execute external repositories.'
  };
}

function main() {
  const snapshot = JSON.parse(fs.readFileSync(DEFAULT_SNAPSHOT, 'utf8'));
  const registry = JSON.parse(fs.readFileSync(DEFAULT_REGISTRY, 'utf8'));
  const report = validateRepositoryInventory(snapshot, registry);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.ok) process.exitCode = 1;
}

if (require.main === module) main();

module.exports = { isRepositoryIdentity, validateRepositoryInventory };
