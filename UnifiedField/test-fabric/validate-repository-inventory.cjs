'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SNAPSHOT = path.join(ROOT, 'unified-field-repository-inventory.snapshot.json');
const DEFAULT_REGISTRY = path.join(ROOT, 'unified-field-repository-registry.json');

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
    if (names.some(name => typeof name !== 'string' || !name.includes('/'))) {
      errors.push('every inventory row must have an owner/repository name');
    }
    if (new Set(names).size !== names.length) errors.push('inventory contains duplicate repository names');
    if (snapshot.pagination.uniqueRepositoryCount !== repositories.length) {
      errors.push('uniqueRepositoryCount does not match repository rows');
    }
    if (snapshot.pagination.duplicateCount !== 0) {
      errors.push('inventory snapshot reports duplicate rows');
    }
    const pageTotal = snapshot.pagination.pageCounts.reduce(
      (sum, count) => sum + (Number.isInteger(count) ? count : 0), 0
    );
    if (pageTotal !== snapshot.pagination.rawResultCount) {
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
      if (typeof component.repository !== 'string' || !component.repository.includes('/')) {
        errors.push('component ' + component.id + ' has no owner/repository identity');
      }
      if (typeof component.status !== 'string' || !component.status) {
        errors.push('component ' + component.id + ' has no explicit status');
      }
      if (component.status === 'verified' &&
          (typeof component.evidence !== 'string' || !component.evidence.trim())) {
        errors.push('verified component ' + component.id + ' has no evidence description');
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

module.exports = { validateRepositoryInventory };
