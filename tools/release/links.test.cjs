'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyLinks, LINKS } = require('../../src/core/artifact-links.js');
const hash = n => n.toString(16).padStart(64, '0');
function packet() {
  const e = {
    bundleManifest: { manifestId: hash(1) },
    handoffSeal: { sealId: hash(2), manifestHash: hash(1) },
    handoffIndex: { indexId: hash(3), sealHash: hash(2) },
    auditReceipt: { receiptId: hash(4), indexHash: hash(3) },
    auditSeal: { sealId: hash(5), manifestHash: hash(1), receiptHash: hash(4) },
    sealAnchor: { anchorHash: hash(6), sealHash: hash(5) },
    airgapReceipt: { receiptId: hash(7), anchorHash: hash(6), bundleHash: hash(8) },
    handoffAttestation: { attestationId: hash(9), receiptHash: hash(7) },
    bundleProof: { proofId: hash(10), attestationHash: hash(9), bundleHash: hash(8) },
    finalSeal: { sealId: hash(11), proofHash: hash(10), bundleHash: hash(8) },
    custodyLedger: { sealHash: hash(11) }
  };
  return { version: 'ReleaseEvidenceSet v1', evidence: e };
}
test('verifies every declared parent hash and shared bundle hash', () => {
  const result = verifyLinks(packet());
  assert.equal(result.decision, 'release');
  assert.equal(result.exitCode, 0);
  assert.equal(result.linksVerified, LINKS.length + 1);
});
test('rejects a broken parent link', () => {
  const value = packet();
  value.evidence.handoffAttestation.receiptHash = hash(99);
  const result = verifyLinks(value);
  assert.equal(result.decision, 'invalid');
  assert.equal(result.exitCode, 2);
  assert.equal(result.failures[0].artifact, 'handoffAttestation');
});
test('rejects missing artifacts and malformed hashes', () => {
  const missing = packet();
  delete missing.evidence.finalSeal;
  assert.equal(verifyLinks(missing).exitCode, 2);
  const malformed = packet();
  malformed.evidence.bundleProof.bundleHash = 'bad';
  assert.equal(verifyLinks(malformed).exitCode, 2);
});
test('rejects a bundle hash fork between receipt, proof, and final seal', () => {
  const value = packet();
  value.evidence.finalSeal.bundleHash = hash(77);
  assert.equal(verifyLinks(value).exitCode, 2);
});
