'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateRepositoryInventory } = require('./validate-repository-inventory.cjs');

const ROOT = path.resolve(__dirname, '..');
const snapshot = JSON.parse(fs.readFileSync(path.join(ROOT, 'unified-field-repository-inventory.snapshot.json'), 'utf8'));
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'unified-field-repository-registry.json'), 'utf8'));

test('repository inventory pagination, uniqueness and registry identity reconcile', () => {
  const report = validateRepositoryInventory(snapshot, registry);
  assert.equal(report.ok, true, report.errors.join('; '));
  assert.equal(report.repositoriesObserved, snapshot.pagination.uniqueRepositoryCount);
  assert.equal(report.registryComponents, registry.components.length);
  assert.equal(report.externalRepositoryCodeExecution, false);
});

test('inventory remains explicitly scoped and unreviewed repositories are not treated as test-ready', () => {
  const report = validateRepositoryInventory(snapshot, registry);
  assert.equal(report.scope, 'complete_for_this_paginated_search_query_only');
  assert.equal(report.discoveredUnreviewed, snapshot.repositories.filter(item => item.status === 'discovered_unreviewed').length);
  assert.match(report.note, /does not inspect source code, approve licenses, or execute external repositories/);
});

test('duplicate repository names fail closed', () => {
  const duplicate = structuredClone(snapshot);
  duplicate.repositories.push({ ...duplicate.repositories[0] });
  duplicate.pagination.uniqueRepositoryCount += 1;
  const report = validateRepositoryInventory(duplicate, registry);
  assert.equal(report.ok, false);
  assert.ok(report.errors.includes('inventory contains duplicate repository names'));
});

test('verified registry entries require an evidence description', () => {
  const invalid = structuredClone(registry);
  invalid.components.push({
    id: 'invalid-verified-fixture',
    repository: 'example/fixture',
    status: 'verified'
  });
  const report = validateRepositoryInventory(snapshot, invalid);
  assert.equal(report.ok, false);
  assert.ok(report.errors.includes('verified component invalid-verified-fixture has no evidence description'));
});

test('rejects malformed repository identities and case-insensitive duplicates', () => {
  for (const identity of ['owner/', '/repo', 'owner/repo/extra', '/']) {
    const invalid = structuredClone(snapshot);
    invalid.repositories[0].repository = identity;
    assert.equal(validateRepositoryInventory(invalid, registry).ok, false, identity);
  }
  const duplicate = structuredClone(snapshot);
  duplicate.repositories[1].repository = duplicate.repositories[0].repository.toUpperCase();
  assert.ok(validateRepositoryInventory(duplicate, registry).errors.includes('inventory contains duplicate repository names'));
});

test('rejects invalid page counts and missing inventory rows even when unique count is adjusted', () => {
  const invalidCount = structuredClone(snapshot);
  invalidCount.pagination.pageCounts[0] = 'invalid';
  assert.ok(validateRepositoryInventory(invalidCount, registry).errors.includes('every pagination page count must be a nonnegative integer'));
  const missing = structuredClone(snapshot);
  missing.repositories.pop();
  missing.pagination.uniqueRepositoryCount -= 1;
  assert.ok(validateRepositoryInventory(missing, registry).errors.includes('rawResultCount does not equal uniqueRepositoryCount plus duplicateCount'));
});

test('reports null registry components as validation errors instead of throwing', () => {
  const invalid = structuredClone(registry);
  invalid.components.push(null);
  const report = validateRepositoryInventory(snapshot, invalid);
  assert.equal(report.ok, false);
  assert.ok(report.errors.includes('registry component must be an object'));
});

test('component accountability is explicit and never inferred from repository namespace', () => {
  const missing = structuredClone(registry);
  delete missing.components[0].accountability;
  assert.ok(validateRepositoryInventory(snapshot, missing).errors.includes('component core-project-hub has no accountability record'));

  const falseOwner = structuredClone(registry);
  falseOwner.components[0].accountability.accountableOwner = 'HeavenzFire';
  assert.ok(validateRepositoryInventory(snapshot, falseOwner).errors.includes('unassigned component core-project-hub must not claim an owner or ownership evidence'));

  const unsupported = structuredClone(registry);
  unsupported.components[0].accountability.ownershipStatus = 'unknown';
  assert.ok(validateRepositoryInventory(snapshot, unsupported).errors.includes('component core-project-hub has an unsupported ownershipStatus'));
});

test('assigned component ownership requires a named owner and evidence', () => {
  const missingEvidence = structuredClone(registry);
  missingEvidence.components[0].accountability = {
    accountableOwner: 'approved-owner',
    ownershipStatus: 'assigned',
    ownershipEvidence: null,
    inventorySteward: 'Instance 29/48'
  };
  assert.ok(validateRepositoryInventory(snapshot, missingEvidence).errors.includes('assigned component core-project-hub requires owner and ownership evidence'));

  const valid = structuredClone(registry);
  valid.components[0].accountability = {
    accountableOwner: 'approved-owner',
    ownershipStatus: 'assigned',
    ownershipEvidence: 'owner-approved component assignment record',
    inventorySteward: 'Instance 29/48'
  };
  assert.equal(validateRepositoryInventory(snapshot, valid).ok, true);
});

test('repository groups must be stable and accurately describe shared repository identities', () => {
  const splitGroup = structuredClone(registry);
  splitGroup.components.find(item => item.id === 'unified-field-browser-bridge').repositoryGroupId = 'repo-wrong-group';
  assert.ok(validateRepositoryInventory(snapshot, splitGroup).errors.some(error => error.includes('inconsistent repositoryGroupId')));

  const sharedGroup = structuredClone(registry);
  sharedGroup.components.find(item => item.repository === 'HeavenzFire/OpenSourceAIHub').repositoryGroupId =
    sharedGroup.components[0].repositoryGroupId;
  assert.ok(validateRepositoryInventory(snapshot, sharedGroup).errors.some(error => error.includes('shared by different repositories')));

  const wrongRelationship = structuredClone(registry);
  wrongRelationship.components[0].repositoryRelationship = 'single_component_record_for_repository';
  assert.ok(validateRepositoryInventory(snapshot, wrongRelationship).errors.some(error => error.includes('incorrect repositoryRelationship')));
});

test('malformed registry containers and repository values return validation errors without throwing', () => {
  const missingComponents = structuredClone(registry);
  delete missingComponents.components;
  assert.doesNotThrow(() => validateRepositoryInventory(snapshot, missingComponents));
  assert.ok(validateRepositoryInventory(snapshot, missingComponents).errors.includes('registry components must be an array'));

  const malformedRepository = structuredClone(registry);
  malformedRepository.components.push({
    id: 'malformed-repository-fixture',
    repository: 42,
    status: 'reviewed',
    repositoryGroupId: 'repo-malformed',
    accountability: {
      accountableOwner: null,
      ownershipStatus: 'unassigned',
      ownershipEvidence: null,
      inventorySteward: 'Instance 29/48'
    },
    repositoryRelationship: 'single_component_record_for_repository'
  });
  assert.doesNotThrow(() => validateRepositoryInventory(snapshot, malformedRepository));
  assert.ok(validateRepositoryInventory(snapshot, malformedRepository).errors.includes('component malformed-repository-fixture has no owner/repository identity'));
});


test('every discovered repository has explicit provenance, license, and test review state', () => {
  const report = validateRepositoryInventory(snapshot, registry);
  assert.equal(report.ok, true, report.errors.join('; '));
  assert.equal(report.provenanceUnreviewed, snapshot.repositories.length);
  assert.equal(report.licensesUnreviewed, snapshot.repositories.length);
  assert.equal(report.testsNotRun, snapshot.repositories.length);
});

test('missing per-repository review state fails closed', () => {
  const invalid = structuredClone(snapshot);
  delete invalid.repositories[0].review;
  const report = validateRepositoryInventory(invalid, registry);
  assert.equal(report.ok, false);
  assert.ok(report.errors.some(error => error.includes('has no explicit provenance/license/test review state')));
});

test('reviewed provenance and licenses require evidence and a review timestamp', () => {
  for (const field of ['provenance', 'license']) {
    const invalid = structuredClone(snapshot);
    invalid.repositories[0].review[field + 'Status'] = 'reviewed';
    assert.ok(validateRepositoryInventory(invalid, registry).errors.some(error => error.includes('requires evidence and reviewedAt')));
  }
});

test('test pass or failure requires evidence and a review timestamp', () => {
  for (const state of ['passed', 'failed']) {
    const invalid = structuredClone(snapshot);
    invalid.repositories[0].review.testStatus = state;
    assert.ok(validateRepositoryInventory(invalid, registry).errors.some(error => error.includes('require evidence and reviewedAt')));
  }
});

test('malformed evidence state and unsupported review labels fail closed', () => {
  const invalid = structuredClone(snapshot);
  invalid.repositories[0].review.licenseStatus = 'approved-without-review';
  invalid.repositories[1].review.testEvidence = null;
  const errors = validateRepositoryInventory(invalid, registry).errors;
  assert.ok(errors.some(error => error.includes('invalid license review state')));
  assert.ok(errors.some(error => error.includes('invalid test review state')));
});


test('reviewed provenance requires immutable commit-bound evidence', () => {
  const invalid = structuredClone(snapshot);
  invalid.repositories[0].review.provenanceStatus = 'reviewed';
  invalid.repositories[0].review.reviewedAt = '2026-12-28T00:00:00.000Z';
  invalid.repositories[0].review.provenanceEvidence = [{ ref: 'README.md', note: 'looked at file' }];
  assert.ok(validateRepositoryInventory(invalid, registry).errors.some(error => error.includes('requires immutable evidence and reviewedAt')));

  const valid = structuredClone(snapshot);
  valid.repositories[0].review.provenanceStatus = 'reviewed';
  valid.repositories[0].review.reviewedAt = '2026-12-28T00:00:00.000Z';
  valid.repositories[0].review.provenanceEvidence = [{
    ref: 'https://github.com/HeavenzFire/HeavenzFire/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/README.md',
    commitSha: 'a'.repeat(40),
    note: 'Repository origin and source attribution reviewed.'
  }];
  assert.equal(validateRepositoryInventory(valid, registry).ok, true);
});

test('executed tests require exact commit, command, and result evidence', () => {
  const invalid = structuredClone(snapshot);
  invalid.repositories[0].review.testStatus = 'passed';
  invalid.repositories[0].review.reviewedAt = '2026-12-28T00:00:00.000Z';
  invalid.repositories[0].review.testEvidence = [{
    ref: 'https://github.com/HeavenzFire/HeavenzFire/actions',
    commitSha: 'b'.repeat(40),
    note: 'Test suite passed.'
  }];
  assert.ok(validateRepositoryInventory(invalid, registry).errors.some(error => error.includes('command, result')));

  const valid = structuredClone(snapshot);
  valid.repositories[0].review.testStatus = 'passed';
  valid.repositories[0].review.reviewedAt = '2026-12-28T00:00:00.000Z';
  valid.repositories[0].review.testEvidence = [{
    ref: 'https://github.com/HeavenzFire/HeavenzFire/actions/runs/1',
    commitSha: 'b'.repeat(40),
    note: 'Exact-SHA test run.',
    command: 'npm test',
    result: 'passed: 42 tests'
  }];
  assert.equal(validateRepositoryInventory(valid, registry).ok, true);
});

test('unreviewed and not-run states cannot carry misleading evidence', () => {
  const invalid = structuredClone(snapshot);
  invalid.repositories[0].review.provenanceEvidence = [{
    ref: 'README.md', commitSha: 'a'.repeat(40), note: 'unreviewed'
  }];
  assert.ok(validateRepositoryInventory(invalid, registry).errors.some(error => error.includes('must not claim evidence or reviewedAt')));
});
