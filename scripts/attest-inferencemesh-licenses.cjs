#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const file = path.resolve(__dirname, '../artifacts/inference-mesh/license-attestations.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const captureIndexFile = path.resolve(__dirname, '../artifacts/inference-mesh/legal-capture-index.json');
const captureIndex = JSON.parse(fs.readFileSync(captureIndexFile, 'utf8'));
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
const required = ['licenseExpression', 'evidenceUrl', 'evidenceSha256', 'reviewedBy', 'reviewedAt', 'scope'];
const errors = [];
const attestations = Array.isArray(data.attestations) ? data.attestations : [];
const names = attestations.map(entry => entry && entry.repository).sort();
if (attestations.length !== 8) errors.push('Exactly eight repository attestations are required');
if (names.some((name, index) => name !== expected[index])) errors.push('Attestations must cover each canonical private target exactly once');
if (new Set(names).size !== names.length) errors.push('Duplicate repository attestations are not allowed');
for (const entry of attestations) {
  if (!entry || typeof entry.repository !== 'string') {
    errors.push('Attestation repository name is required');
    continue;
  }
  for (const field of required) {
    if (typeof entry[field] !== 'string' || !entry[field].trim() || entry[field].startsWith('PENDING_')) {
      errors.push(entry.repository + ': missing ' + field);
    }
  }
  if (typeof entry.licenseExpression === 'string' &&
      (entry.licenseExpression.startsWith('PENDING_') || !/^[A-Za-z0-9.+() -]+$/.test(entry.licenseExpression))) {
    errors.push(entry.repository + ': licenseExpression must be a reviewed SPDX expression');
  }
  if (typeof entry.evidenceUrl === 'string' && !/^https:\/\//i.test(entry.evidenceUrl)) {
    errors.push(entry.repository + ': evidenceUrl must be an HTTPS evidence reference');
  }
  if (typeof entry.evidenceSha256 === 'string' && !/^[a-f0-9]{64}$/.test(entry.evidenceSha256)) {
    errors.push(entry.repository + ': evidenceSha256 must be a lowercase 64-character SHA-256');
  }
  if (typeof entry.reviewedAt === 'string' &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/.test(entry.reviewedAt) ||
       Number.isNaN(Date.parse(entry.reviewedAt)))) {
    errors.push(entry.repository + ': reviewedAt must be a UTC ISO-8601 timestamp');
  }
  if (typeof entry.catalogSourceLicenseClaim !== 'string' || !entry.catalogSourceLicenseClaim.trim()) {
    errors.push(entry.repository + ': catalog source-license claim is required');
  }
  if (!['PENDING_REVIEW', 'REVIEWED_BY_PROJECT_APPROVER', 'OWNER_APPROVED_SOURCE_LICENSE_SCOPE_ONLY', 'NOT_APPLICABLE'].includes(entry.sourceLicenseEvidenceStatus)) {
    errors.push(entry.repository + ': source license evidence status must remain explicit');
  }
  if (!['per-model', 'provider-terms'].includes(entry.modelLicenseClass)) {
    errors.push(entry.repository + ': model license class must be per-model or provider-terms');
  }
  if (typeof entry.modelLicenseEvidenceStatus !== 'string' || !entry.modelLicenseEvidenceStatus.startsWith('PENDING_')) {
    errors.push(entry.repository + ': model/provider terms must remain pending until evidence is reviewed');
  }
  if (!Array.isArray(entry.requiredEvidence) || entry.requiredEvidence.length === 0) {
    errors.push(entry.repository + ': required license evidence list is missing');
  }
  if (entry.modelWeightsPulled !== false || entry.modelWeightsVendored !== false) {
    errors.push(entry.repository + ': model weights must remain absent');
  }
  if (entry.modelLicenseClass === 'provider-terms' && entry.suppliedResultsOnly !== true) {
    errors.push(entry.repository + ': provider terms apply only to supplied-result targets');
  }
  if (entry.modelLicenseClass === 'per-model' && entry.suppliedResultsOnly !== false) {
    errors.push(entry.repository + ': runtime target must require per-model license evidence');
  }
  if (entry.useAllowed !== true) errors.push(entry.repository + ': scoped source-code use must be explicitly approved');
  if (typeof entry.scope !== 'string' || !/only/i.test(entry.scope)) {
    errors.push(entry.repository + ': useAllowed requires an explicit narrow source-only scope');
  }
  if (entry.adapterSourceUseAllowed !== true) {
    errors.push(entry.repository + ': adapterSourceUseAllowed must be explicitly true');
  }
  if (entry.modelUseAllowed !== false) {
    errors.push(entry.repository + ': modelUseAllowed must remain false until exact model rights are evidenced');
  }
  if (entry.providerUseAllowed !== false) {
    errors.push(entry.repository + ': providerUseAllowed must remain false until provider terms are captured and reviewed');
  }
  if (entry.modelLicenseClass === 'provider-terms') {
    const terms = (captureIndex.providerTerms || []).find(item => item.repository === entry.repository);
    if (!terms || terms.status !== 'CAPTURED_BYTES' || terms.approved !== true ||
        typeof terms.provider !== 'string' || !terms.provider.trim() ||
        typeof terms.storedAt !== 'string' || !terms.storedAt.trim() ||
        !Number.isSafeInteger(terms.bytes) || terms.bytes < 1 ||
        typeof terms.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(terms.sha256) ||
        typeof terms.reviewedBy !== 'string' || !terms.reviewedBy.trim()) {
      errors.push(entry.repository + ': provider terms require identified provider, reviewed exact-byte capture, SHA-256, and explicit approval');
    } else {
      const termsPath = path.resolve(__dirname, '..', terms.storedAt);
      try {
        const bytes = fs.readFileSync(termsPath);
        if (bytes.length !== terms.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== terms.sha256) {
          errors.push(entry.repository + ': provider terms capture byte count or SHA-256 mismatch');
        }
      } catch {
        errors.push(entry.repository + ': provider terms capture file is missing or unreadable');
      }
    }
  }
}
const scopedSourceLicenseApproved = attestations.filter(entry => entry.useAllowed === true && entry.modelLicenseClass === 'per-model' && entry.sourceLicenseEvidenceStatus === 'OWNER_APPROVED_SOURCE_LICENSE_SCOPE_ONLY').length;
const providerTermsApproved = attestations.filter(entry => entry.useAllowed === true && entry.modelLicenseClass === 'provider-terms' && entry.modelLicenseEvidenceStatus === 'REVIEWED_PROVIDER_TERMS').length;
const fullRightsApproved = attestations.filter(entry => entry.useAllowed === true &&
  (entry.modelLicenseClass === 'per-model' ? !String(entry.modelLicenseEvidenceStatus || '').startsWith('PENDING_') :
    entry.modelLicenseEvidenceStatus === 'REVIEWED_PROVIDER_TERMS')).length;
const providerTermsCaptured = (captureIndex.providerTerms || []).filter(terms => terms.status === 'CAPTURED_BYTES' &&
  Number.isSafeInteger(terms.bytes) && terms.bytes > 0 && /^[a-f0-9]{64}$/.test(terms.sha256 || '')).length;
const result = {
  schema: 'heavenzfire.inferencemesh.license-validation.v2',
  status: errors.length ? 'BLOCKED' : 'PASS',
  checked: attestations.length,
  scopedSourceLicenseApproved,
  providerTermsApproved,
  fullRightsApproved,
  pendingFullRights: attestations.length - fullRightsApproved,
  providerTermsCaptured,
  errors,
  networkCalls: 0,
  modelPulls: 0,
  spendUsd: 0,
  scopedSourceApprovals: attestations.filter(entry => entry.useAllowed === true && entry.adapterSourceUseAllowed === true).length,
  adapterSourceApprovals: attestations.filter(entry => entry.adapterSourceUseAllowed === true && entry.sourceCapture && entry.sourceCapture.status === 'OWNER_APPROVED_PRIVATE_ADAPTER_SOURCE_ONLY').length,
  modelUseAllowed: attestations.filter(entry => entry.modelUseAllowed === true).length,
  providerUseAllowed: attestations.filter(entry => entry.providerUseAllowed === true).length,
  sourceAndModelLicenseSeparationVerified: attestations.length === 8 && attestations.every(entry =>
    typeof entry.catalogSourceLicenseClaim === 'string' && typeof entry.modelLicenseClass === 'string' &&
    Array.isArray(entry.requiredEvidence) && entry.modelWeightsPulled === false && entry.modelWeightsVendored === false &&\n    entry.modelUseAllowed === false && entry.providerUseAllowed === false)
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length && !process.argv.includes('--report-only')) process.exitCode = 1;
