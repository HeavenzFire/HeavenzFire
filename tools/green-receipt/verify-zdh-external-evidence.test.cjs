'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyEvidenceDocument } = require('./verify-zdh-external-evidence.cjs');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../../production-freeze/evidence/zdh-llama-server-evidence.v1.json'), 'utf8'));
const fullCommit = 'e7084703f41d616e83626bce467fe968ae5e30f1';
const resolveCommit = prefix => fullCommit.startsWith(prefix) ? fullCommit : null;

test('signed ZDH measurement verifies as provenance but cannot become production PASS without original bytes and full signed commit', () => {
  const result = verifyEvidenceDocument(fixture, { resolveCommit });
  assert.equal(result.signatureVerified, true);
  assert.equal(result.canonicalSha256Verified, true);
  assert.equal(result.resolvedSourceCommit, fullCommit);
  assert.equal(result.status, 'PROVENANCE_ONLY');
  assert.equal(result.productionEligible, false);
  assert.deepEqual(result.reasons, [
    'original_receipt_bytes_not_verified',
    'model_blob_bytes_not_verified',
    'signed_source_commit_is_prefix_only',
    'signed_source_tree_missing',
    'signed_source_commit_not_current_freeze_head'
  ]);
});

test('tampered ZDH payload is rejected before provenance is accepted', () => {
  const changed = structuredClone(fixture);
  changed.payload.receipt.tokens_predicted = 101;
  assert.throws(() => verifyEvidenceDocument(changed, { resolveCommit }), /zdh_payload_digest_mismatch/);
});

test('tampered Ed25519 signature is rejected', () => {
  const changed = structuredClone(fixture);
  changed.signature_base64 = Buffer.alloc(64).toString('base64');
  assert.throws(() => verifyEvidenceDocument(changed, { resolveCommit }), /zdh_ed25519_signature_invalid/);
});

test('unresolvable or ambiguous source commit prefix is rejected', () => {
  assert.throws(() => verifyEvidenceDocument(fixture, { resolveCommit: () => null }), /zdh_source_commit_unresolved_or_ambiguous/);
});
