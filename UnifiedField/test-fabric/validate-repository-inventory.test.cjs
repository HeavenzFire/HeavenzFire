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
