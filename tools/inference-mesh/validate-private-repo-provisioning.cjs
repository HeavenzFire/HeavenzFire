'use strict';

const EXPECTED = Object.freeze({
  whisper: 'heavenzfire-inference-whisper',
  embeddings: 'heavenzfire-inference-embeddings',
  ollama: 'heavenzfire-inference-ollama',
  'llama-cpp': 'heavenzfire-inference-llama-cpp',
  'openai-compat': 'heavenzfire-inference-openai-compat',
  gpt: 'heavenzfire-brain-samples-gpt',
  gemini: 'heavenzfire-brain-samples-gemini',
  muse: 'heavenzfire-brain-samples-muse'
});

function validateProvisioning(manifest, catalog) {
  if (!manifest || manifest.schema !== 'heavenzfire.inference-mesh.private-repo-provisioning.v1' ||
      manifest.owner !== 'HeavenzFire' || manifest.connectorRepositoryCreationSupported !== false ||
      manifest.executionPerformed !== false) throw new Error('private_repo_manifest_or_execution_policy_invalid');
  if (!catalog || catalog.schema !== 'heavenzfire.inference-mesh.catalog.v1') throw new Error('inference_catalog_invalid');
  if (!Array.isArray(manifest.repositories)) throw new Error('private_repo_targets_missing');
  const targets = manifest.repositories.filter(item => item.status === 'not-created');
  if (targets.length !== 8) throw new Error('exactly_eight_not_created_private_targets_required');
  const seen = new Set();
  for (const target of targets) {
    if (!target || EXPECTED[target.sourceId] !== target.name || seen.has(target.sourceId) ||
        target.visibility !== 'private' || !target.licenseAttestation ||
        !/^PENDING/.test(target.licenseAttestation.status || '') ||
        !Array.isArray(target.licenseAttestation.requiredEvidence) ||
        target.licenseAttestation.requiredEvidence.length === 0 ||
        target.licenseAttestation.weightsVendored !== false ||
        target.licenseAttestation.modelPulls !== false) {
      throw new Error('private_repo_target_or_license_attestation_invalid');
    }
    seen.add(target.sourceId);
    if (['gpt', 'gemini', 'muse'].includes(target.sourceId)) {
      if (target.sourceLicense !== 'not-applicable' || target.modelLicense !== 'provider-terms' ||
          !target.licenseAttestation.requiredEvidence.includes('providerTermsReference')) {
        throw new Error('supplied_result_provider_terms_missing');
      }
    } else if (!target.sourceLicense || target.modelLicense !== 'per-model' ||
        !target.licenseAttestation.requiredEvidence.includes('exactModelRevision') ||
        !target.licenseAttestation.requiredEvidence.includes('modelLicenseEvidence')) {
      throw new Error('runtime_model_license_attestation_missing');
    }
  }
  if (seen.size !== 8) throw new Error('private_repo_target_set_incomplete');
  const catalogTargets = [
    ...catalog.engines.filter(x => ['whisper','embeddings','ollama','llama.cpp','openai-compatible'].includes(x.id))
      .map(x => ({ name: x.privateRepo.split('/').pop(), sourceLicense: x.sourceLicense, modelLicense: x.modelLicense })),
    ...catalog.suppliedBrains.filter(x => ['gpt-supplied','gemini-supplied','muse-supplied'].includes(x.id))
      .map(x => ({ name: x.privateRepo.split('/').pop(), sourceLicense: 'not-applicable', modelLicense: 'provider-terms' }))
  ];
  for (const target of targets) {
    const item = catalogTargets.find(x => x.name === target.name);
    if (!item || item.sourceLicense !== target.sourceLicense || item.modelLicense !== target.modelLicense) {
      throw new Error('catalog_and_provisioning_license_drift:' + target.name);
    }
  }
  return {
    status: 'PLAN_ONLY',
    targetCount: targets.length,
    licenseAttestationsPending: targets.length,
    sideEffects: { repositoriesCreated: 0, modelPulls: 0, networkCalls: 0, secretsRead: 0, spendUsd: 0 },
    targets: targets.map(x => ({ name: x.name, sourceId: x.sourceId, sourceLicense: x.sourceLicense,
      modelLicense: x.modelLicense, licenseStatus: x.licenseAttestation.status }))
  };
}

module.exports = { EXPECTED, validateProvisioning };
