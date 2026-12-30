'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function verifyEvidenceDocument(document, options = {}) {
  if (!document || typeof document !== 'object' || !document.payload ||
      document.algorithm !== 'Ed25519' || typeof document.signature_base64 !== 'string' ||
      typeof document.public_key_pem !== 'string') throw new Error('zdh_evidence_shape_invalid');
  const payloadBytes = Buffer.from(JSON.stringify(document.payload), 'utf8');
  if (sha256(payloadBytes) !== document.canonical_sha256) throw new Error('zdh_payload_digest_mismatch');
  const key = crypto.createPublicKey(document.public_key_pem);
  const signature = Buffer.from(document.signature_base64, 'base64');
  if (signature.length !== 64 || !crypto.verify(null, payloadBytes, key, signature)) {
    throw new Error('zdh_ed25519_signature_invalid');
  }
  const payload = document.payload;
  const receipt = payload.receipt;
  if (!receipt || receipt.model !== 'qwen2.5:0.5b' ||
      receipt.engine !== 'llama-server (Ollama-bundled llama.cpp)' ||
      receipt.endpoint !== '127.0.0.1:18080/completion' ||
      receipt.tokens_predicted !== 100 ||
      !Number.isFinite(receipt.timings?.predicted_per_second) ||
      receipt.timings.predicted_per_second <= 0 ||
      !/^[a-f0-9]{64}$/.test(receipt.blob_sha256 || '') ||
      !/^[a-f0-9]{64}$/.test(payload.receipt_file_sha256 || '')) {
    throw new Error('zdh_receipt_measurement_shape_invalid');
  }
  const prefix = payload.source_head;
  if (typeof prefix !== 'string' || !/^[a-f0-9]{7,40}$/.test(prefix)) {
    throw new Error('zdh_source_commit_prefix_invalid');
  }
  const resolvedCommit = options.resolveCommit ? options.resolveCommit(prefix) : null;
  if (!/^[a-f0-9]{40}$/.test(resolvedCommit || '') || !resolvedCommit.startsWith(prefix)) {
    throw new Error('zdh_source_commit_unresolved_or_ambiguous');
  }
  const receiptBytesVerified = Buffer.isBuffer(options.receiptBytes) &&
    sha256(options.receiptBytes) === payload.receipt_file_sha256;
  const blobBytesVerified = Buffer.isBuffer(options.blobBytes) &&
    sha256(options.blobBytes) === receipt.blob_sha256;
  const exactSignedCommit = prefix.length === 40;
  const exactSignedTree = /^[a-f0-9]{40}$/.test(payload.source_tree_sha || '');
  const exactExpectedHead = typeof options.expectedCommit === 'string' && resolvedCommit === options.expectedCommit;
  const productionEligible = receiptBytesVerified && blobBytesVerified && exactSignedCommit && exactSignedTree && exactExpectedHead;
  const reasons = [];
  if (!receiptBytesVerified) reasons.push('original_receipt_bytes_not_verified');
  if (!blobBytesVerified) reasons.push('model_blob_bytes_not_verified');
  if (!exactSignedCommit) reasons.push('signed_source_commit_is_prefix_only');
  if (!exactSignedTree) reasons.push('signed_source_tree_missing');
  if (!exactExpectedHead) reasons.push('signed_source_commit_not_current_freeze_head');
  return Object.freeze({
    schema: 'heavenzfire.zdh-external-evidence-verification.v1',
    status: productionEligible ? 'VERIFIED' : 'PROVENANCE_ONLY',
    signatureVerified: true,
    canonicalSha256Verified: true,
    sourceCommitPrefix: prefix,
    resolvedSourceCommit: resolvedCommit,
    exactSignedCommit,
    exactSignedTree,
    exactExpectedHead,
    receiptBytesVerified,
    blobBytesVerified,
    productionEligible,
    reasons
  });
}

function main() {
  const file = path.resolve(process.argv[2] || 'production-freeze/evidence/zdh-llama-server-evidence.v1.json');
  const document = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = verifyEvidenceDocument(document, {
    expectedCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    resolveCommit(prefix) {
      return execFileSync('git', ['rev-parse', '--verify', prefix + '^{commit}'], { encoding: 'utf8' }).trim();
    },
    receiptBytes: process.env.HF_ZDH_ORIGINAL_RECEIPT_PATH
      ? fs.readFileSync(process.env.HF_ZDH_ORIGINAL_RECEIPT_PATH) : null,
    blobBytes: process.env.HF_ZDH_MODEL_BLOB_PATH
      ? fs.readFileSync(process.env.HF_ZDH_MODEL_BLOB_PATH) : null
  });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (!result.signatureVerified || !result.canonicalSha256Verified) process.exitCode = 1;
}

if (require.main === module) {
  try { main(); } catch (error) {
    process.stderr.write(String(error.stack || error) + '\n');
    process.exitCode = 1;
  }
}
module.exports = { sha256, verifyEvidenceDocument };
