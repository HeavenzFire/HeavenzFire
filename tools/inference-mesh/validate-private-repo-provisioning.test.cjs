'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateProvisioning, EXPECTED } = require('./validate-private-repo-provisioning.cjs');

const root = path.resolve(__dirname, '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'UnifiedField/InferenceMesh/private-repo-provisioning.json'), 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'UnifiedField/InferenceMesh/catalog.json'), 'utf8'));

test('validates exactly the eight remaining private repositories against the engine catalog', () => {
  const plan = validateProvisioning(manifest, catalog);
  assert.equal(plan.status, 'PLAN_ONLY');
  assert.equal(plan.targetCount, 8);
  assert.equal(plan.licenseAttestationsPending, 8);
  assert.equal(plan.targets.length, Object.keys(EXPECTED).length);
});

test('keeps repository creation, pulls, network, secrets, and spend at zero', () => {
  const plan = validateProvisioning(manifest, catalog);
  assert.deepEqual(plan.sideEffects, { repositoriesCreated: 0, modelPulls: 0, networkCalls: 0, secretsRead: 0, spendUsd: 0 });
});

test('requires exact model revision and license evidence for local runtimes', () => {
  for (const target of manifest.repositories.filter(x => x.status === 'not-created' && !['gpt','gemini','muse'].includes(x.sourceId))) {
    assert.ok(target.licenseAttestation.requiredEvidence.includes('exactModelRevision'));
    assert.ok(target.licenseAttestation.requiredEvidence.includes('modelLicenseEvidence'));
    assert.equal(target.licenseAttestation.modelPulls, false);
  }
});

test('requires provider terms and output provenance for supplied-result repositories', () => {
  for (const target of manifest.repositories.filter(x => ['gpt','gemini','muse'].includes(x.sourceId))) {
    assert.equal(target.modelLicense, 'provider-terms');
    assert.ok(target.licenseAttestation.requiredEvidence.includes('providerTermsReference'));
    assert.ok(target.licenseAttestation.requiredEvidence.includes('turnProvenance'));
  }
});

test('rejects a missing target or a license drift against the catalog', () => {
  const incomplete = structuredClone(manifest);
  incomplete.repositories = incomplete.repositories.filter(x => x.sourceId !== 'muse');
  assert.throws(() => validateProvisioning(incomplete, catalog), /exactly_eight/);
  const drift = structuredClone(manifest);
  drift.repositories.find(x => x.sourceId === 'whisper').sourceLicense = 'GPL-3.0';
  assert.throws(() => validateProvisioning(drift, catalog), /catalog_and_provisioning_license_drift/);
});
