'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const gate = require('../../src/core/release-gate.js');
const modules = {
  bundleManifest: require('../../src/core/bundle-manifest.js'),
  handoffSeal: require('../../src/core/handoff-seal.js'),
  handoffIndex: require('../../src/core/handoff-index.js'),
  auditReceipt: require('../../src/core/audit-receipt.js'),
  auditSeal: require('../../src/core/audit-seal.js'),
  sealAnchor: require('../../src/core/seal-anchor.js'),
  airgapReceipt: require('../../src/core/airgap-receipt.js'),
  handoffAttestation: require('../../src/core/handoff-attestation.js'),
  bundleProof: require('../../src/core/bundle-proof.js'),
  finalSeal: require('../../src/core/final-seal.js'),
  custodyLedger: require('../../src/core/custody-ledger.js')
};
const commitSha = 'a'.repeat(40), timestamp = '2026-12-29T12:00:00.000Z';
const hash = n => n.toString(16).padStart(64, '0');
function fixture(overrides = {}) {
  const keys = {}, publicKeys = {}, evidence = {};
  for (const name of gate.NAMES) {
    keys[name] = crypto.generateKeyPairSync('ed25519');
    publicKeys[name] = keys[name].publicKey.export({ type: 'spki', format: 'pem' }).toString();
  }
  const inputs = {
    bundleManifest: { commitSha, sealHash: hash(1), parentHash: hash(0), seq: 1, decision: 'ok', timestamp },
    handoffSeal: { commitSha, manifestHash: hash(2), recipientHash: hash(3), decision: 'ok', timestamp },
    handoffIndex: { commitSha, sealHash: hash(4), auditHash: hash(5), seq: 1, decision: 'ok', timestamp },
    auditReceipt: { commitSha, indexHash: hash(6), parityScore: 1, decision: 'ok', timestamp },
    auditSeal: { commitSha, manifestHash: hash(7), receiptHash: hash(8), decision: 'seal', timestamp },
    sealAnchor: { commitSha, sealHash: hash(9), seq: 1, decision: 'ok', timestamp },
    airgapReceipt: { commitSha, anchorHash: hash(10), bundleHash: hash(11), decision: 'accept', timestamp },
    handoffAttestation: { commitSha, receiptHash: hash(12), operatorHash: hash(13), decision: 'attest', timestamp },
    bundleProof: { commitSha, attestationHash: hash(14), bundleHash: hash(15), decision: 'ok', timestamp },
    finalSeal: { commitSha, proofHash: hash(16), bundleHash: hash(17), decision: 'seal', timestamp },
    custodyLedger: { commitSha, sealHash: hash(18), seq: 1, decision: 'ok', timestamp }
  };
  const build = name => { evidence[name] = modules[name].build({ ...inputs[name], ...(overrides[name] || {}) }, keys[name].privateKey); };
  build('bundleManifest');
  inputs.handoffSeal.manifestHash = evidence.bundleManifest.manifestId; build('handoffSeal');
  inputs.handoffIndex.sealHash = evidence.handoffSeal.sealId; build('handoffIndex');
  inputs.auditReceipt.indexHash = evidence.handoffIndex.indexId; build('auditReceipt');
  inputs.auditSeal.manifestHash = evidence.bundleManifest.manifestId;
  inputs.auditSeal.receiptHash = evidence.auditReceipt.receiptId; build('auditSeal');
  inputs.sealAnchor.sealHash = evidence.auditSeal.sealId; build('sealAnchor');
  inputs.airgapReceipt.anchorHash = evidence.sealAnchor.anchorHash; inputs.airgapReceipt.bundleHash = hash(15); build('airgapReceipt');
  inputs.handoffAttestation.receiptHash = evidence.airgapReceipt.receiptId; build('handoffAttestation');
  inputs.bundleProof.attestationHash = evidence.handoffAttestation.attestationId; inputs.bundleProof.bundleHash = hash(15); build('bundleProof');
  inputs.finalSeal.proofHash = evidence.bundleProof.proofId; inputs.finalSeal.bundleHash = hash(15); build('finalSeal');
  inputs.custodyLedger.sealHash = evidence.finalSeal.sealId; build('custodyLedger');
  return { packet: { version: 'ReleaseEvidenceSet v1', commitSha, evidence }, publicKeys };
}
test('verifies all 11 signed release artifacts with real Ed25519 keys', () => {
  const { packet, publicKeys } = fixture(), result = gate.verify(packet, { publicKeys });
  assert.equal(result.decision, 'release'); assert.equal(result.exitCode, 0); assert.equal(result.verified, 11);
  for (const name of gate.NAMES) assert.equal(result.results[name].exitCode, 0);
});
test('a valid signed hold blocks release without being called invalid', () => {
  const { packet, publicKeys } = fixture({ finalSeal: { decision: 'hold' } });
  const result = gate.verify(packet, { publicKeys });
  assert.equal(result.decision, 'hold'); assert.equal(result.exitCode, 1);
  assert.equal(result.results.finalSeal.decision, 'hold');
});
test('rejects tampering, missing evidence or keys, and cross-commit artifacts', () => {
  const a = fixture(), changed = structuredClone(a.packet);
  changed.evidence.bundleProof.bundleHash = 'f'.repeat(64);
  assert.equal(gate.verify(changed, { publicKeys: a.publicKeys }).exitCode, 2);
  const missing = structuredClone(a.packet); delete missing.evidence.custodyLedger;
  assert.equal(gate.verify(missing, { publicKeys: a.publicKeys }).exitCode, 2);
  const noKey = { ...a.publicKeys }; delete noKey.airgapReceipt;
  assert.equal(gate.verify(a.packet, { publicKeys: noKey }).exitCode, 2);
  const wrongCommit = structuredClone(a.packet); wrongCommit.evidence.handoffSeal.commitSha = 'b'.repeat(40);
  assert.equal(gate.verify(wrongCommit, { publicKeys: a.publicKeys }).exitCode, 2);
});
test('CLI exits 0 for release, 1 for hold, and 2 for invalid evidence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-gate-'));
  try {
    const cli = path.resolve(__dirname, 'gate.cjs'), packetFile = path.join(dir, 'evidence.json'), keysFile = path.join(dir, 'keys.json');
    const run = value => {
      fs.writeFileSync(packetFile, JSON.stringify(value.packet)); fs.writeFileSync(keysFile, JSON.stringify(value.publicKeys));
      return spawnSync(process.execPath, [cli, packetFile, keysFile], { encoding: 'utf8' });
    };
    assert.equal(run(fixture()).status, 0);
    assert.equal(run(fixture({ custodyLedger: { decision: 'hold' } })).status, 1);
    const invalid = fixture(); invalid.packet.evidence.custodyLedger.signature = 'invalid';
    assert.equal(run(invalid).status, 2);
    assert.equal(spawnSync(process.execPath, [cli], { encoding: 'utf8' }).status, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
