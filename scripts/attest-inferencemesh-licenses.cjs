#!/usr/bin/env node
'use strict';
// Evidence classification only. PASS does not grant adapter, model, or provider rights.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const attestations = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/inference-mesh/license-attestations.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/inference-mesh/legal-capture-index.json'), 'utf8'));
const projectAuth = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/inference-mesh/project-authorization-2026-12-29.json'), 'utf8'));
const expected = [
  'hf-inference-ollama','hf-inference-llama-cpp','hf-inference-whisper','hf-inference-embeddings',
  'hf-inference-openai-compat','hf-inference-supplied-gpt','hf-inference-supplied-gemini','hf-inference-supplied-muse'
].sort();
const upstreamApproved = new Set([
  'hf-inference-ollama','hf-inference-llama-cpp','hf-inference-whisper','hf-inference-embeddings'
]);
const errors = [];
const entries = Array.isArray(attestations.attestations) ? attestations.attestations : [];
const names = entries.map(e => e && e.repository).sort();
if (entries.length !== 8 || names.some((n,i) => n !== expected[i]) || new Set(names).size !== names.length) {
  errors.push('canonical_eight_attestations_mismatch');
}
function readCapture(storedAt, label) {
  if (typeof storedAt !== 'string' || !storedAt || path.isAbsolute(storedAt) || storedAt.split(/[\\/]/).includes('..')) {
    errors.push(label + ':unsafe_capture_path'); return null;
  }
  const target = path.resolve(root, storedAt);
  if (!target.startsWith(root + path.sep)) { errors.push(label + ':capture_path_escape'); return null; }
  try { return fs.readFileSync(target); } catch { errors.push(label + ':capture_missing'); return null; }
}
function sha(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
const sourceCaptures = Array.isArray(index.sourceLicenseCaptures) ? index.sourceLicenseCaptures : [];
if (sourceCaptures.length !== 4) errors.push('exactly_four_upstream_source_license_captures_required');
for (const c of sourceCaptures) {
  const bytes = readCapture(c.storedAt, c.repository || 'source');
  if (!bytes) continue;
  if (bytes.length !== c.bytes || sha(bytes) !== c.sha256) errors.push(c.repository + ':upstream_source_capture_mismatch');
  const matches = entries.filter(e => e?.sourceCapture?.upstreamRepository === c.repository &&
    e.sourceCapture.upstreamRevision === c.revision && e.sourceCapture.storedAt === c.storedAt);
  if (matches.length !== 1) errors.push(c.repository + ':source_capture_attestation_mismatch');
}
const proprietaryCaptures = Array.isArray(index.adapterLicenseCaptures) ? index.adapterLicenseCaptures : [];
if (proprietaryCaptures.length !== 4) errors.push('exactly_four_proprietary_root_notices_required');
for (const c of proprietaryCaptures) {
  const bytes = readCapture(c.storedAt, c.repository || 'proprietary-root');
  if (!bytes) continue;
  if (bytes.length !== c.bytes || sha(bytes) !== c.sha256 || c.status !== 'PROPRIETARY_NOTICE_CAPTURED_NO_GRANT') {
    errors.push(c.repository + ':proprietary_root_notice_mismatch');
  }
}
const adapterCaptures = Array.isArray(index.adapterDirectoryLicenseCaptures) ? index.adapterDirectoryLicenseCaptures : [];
if (adapterCaptures.length !== 8) errors.push('exactly_eight_adapter_directory_license_captures_required');
const noticePath = 'artifacts/inference-mesh/legal-captures/adapters-LICENSE-unlicensed.txt';
const noticeBytes = readCapture(noticePath, 'adapter-directory-license');
const noticeSha = noticeBytes ? sha(noticeBytes) : null;
for (const c of adapterCaptures) {
  const short = String(c.repository || '').split('/').pop();
  const e = entries.find(x => x?.repository === c.repository);
  if (!expected.includes(short) || c.path !== 'adapters/LICENSE' || c.branch !== 'main' ||
      c.status !== 'UNLICENSED_FAIL_CLOSED_NO_PERMISSION' || c.useAllowed !== false ||
      c.storedAt !== noticePath || c.bytes !== noticeBytes?.length || c.sha256 !== noticeSha ||
      c.blobSha !== '4ae535efb68b080966b243acacd0207112fe32d1' || !e) {
    errors.push(short + ':adapter_license_capture_metadata_mismatch');
    continue;
  }
  if (e.adapterSourceUseAllowed !== false || e.useAllowed !== false ||
      e.adapterLicenseFileStatus !== 'UNLICENSED_FAIL_CLOSED_NO_PERMISSION' ||
      e.adapterDirectoryLicenseCapture?.sha256 !== noticeSha) {
    errors.push(short + ':adapter_source_use_must_remain_blocked');
  }
}
for (const e of entries) {
  const short = String(e.repository || '').split('/').pop();
  const sourceAllowed = upstreamApproved.has(short);
  if (e.repositoryLicenseUseAllowed !== sourceAllowed || e.upstreamRuntimeSourceUseAllowed !== sourceAllowed) {
    errors.push(short + ':repository_license_scope_mismatch');
  }
  if (e.useAllowed !== false || e.adapterSourceUseAllowed !== false ||
      e.modelUseAllowed !== false || e.providerUseAllowed !== false) {
    errors.push(short + ':broad_use_permission_must_remain_false');
  }
  if (typeof e.modelLicenseEvidenceStatus !== 'string' || !e.modelLicenseEvidenceStatus.startsWith('PENDING_')) {
    errors.push(short + ':model_rights_must_remain_pending');
  }
  if (e.modelWeightsPulled !== false || e.modelWeightsVendored !== false) errors.push(short + ':model_weights_must_remain_absent');
  if (!Array.isArray(e.requiredEvidence) || e.requiredEvidence.length === 0) errors.push(short + ':required_evidence_missing');
  if (!e.sourceCapture) { errors.push(short + ':repository_license_capture_missing'); continue; }
  const bytes = readCapture(e.sourceCapture.storedAt, short + '-root-license');
  if (bytes && (bytes.length !== e.sourceCapture.bytes || sha(bytes) !== e.sourceCapture.sha256 ||
      e.evidenceSha256 !== sha(bytes) || e.repositoryLicenseSha256 !== sha(bytes))) {
    errors.push(short + ':root_license_capture_hash_mismatch');
  }
  if (!sourceAllowed && e.sourceCapture.status !== 'PROPRIETARY_NOTICE_CAPTURED_NO_GRANT') {
    errors.push(short + ':proprietary_notice_must_not_be_recorded_as_license_grant');
  }
}
const providerTerms = Array.isArray(index.providerTerms) ? index.providerTerms : [];
if (providerTerms.length !== 4 || providerTerms.some(x => x.approved !== false)) errors.push('provider_terms_must_remain_four_unapproved_scopes');
if (projectAuth.authorizationStatus !== 'APPROVED_FOR_PROJECT_INTEGRATION_AND_EVIDENCE_COLLECTION' ||
    projectAuth.legalReviewStatus !== 'NOT_REPRESENTED_AS_INDEPENDENT_LEGAL_OPINION_OR_THIRD_PARTY_LICENSE_GRANT') {
  errors.push('project_approval_scope_missing_or_overstated');
}
const report = {
  schema:'heavenzfire.inferencemesh.license-validation.v3',
  status:errors.length ? 'BLOCKED' : 'PASS',
  meaning:'PASS means evidence and scope classification are internally consistent; it does not authorize adapter, model, or provider use.',
  checked:entries.length, errors,
  repositoryLicenseUseAllowed:entries.filter(e => e.repositoryLicenseUseAllowed === true).length,
  adapterSourceUseAllowed:entries.filter(e => e.adapterSourceUseAllowed === true).length,
  adapterRightsPending:entries.filter(e => e.adapterSourceUseAllowed === false).length,
  modelUseAllowed:entries.filter(e => e.modelUseAllowed === true).length,
  modelRightsPending:entries.filter(e => String(e.modelLicenseEvidenceStatus || '').startsWith('PENDING_')).length,
  providerUseAllowed:entries.filter(e => e.providerUseAllowed === true).length,
  providerRightsPending:providerTerms.filter(e => e.approved !== true).length,
  thirdPartyRightsPending:entries.filter(e => String(e.modelLicenseEvidenceStatus || '').startsWith('PENDING_')).length,
  sourceAndModelLicenseSeparationVerified:entries.length === 8 && entries.every(e => e.modelUseAllowed === false && e.modelWeightsPulled === false && e.modelWeightsVendored === false),
  adapterNoticeSeparationVerified:adapterCaptures.length === 8 && entries.every(e => e.adapterSourceUseAllowed === false),
  approvalScopeVerified:projectAuth.authorizationStatus === 'APPROVED_FOR_PROJECT_INTEGRATION_AND_EVIDENCE_COLLECTION',
  networkCalls:0, modelPulls:0, spendUsd:0
};
process.stdout.write(JSON.stringify(report,null,2)+'\\n');
if (errors.length && !process.argv.includes('--report-only')) process.exitCode=1;
