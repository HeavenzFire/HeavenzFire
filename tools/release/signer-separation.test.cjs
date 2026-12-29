'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const v = require('../../src/core/signer-separation.js');
const links = require('../../src/core/artifact-links.js');
const modules = Object.fromEntries(links.NAMES.map(name => [name, require('../../src/core/' + ({
  bundleManifest:'bundle-manifest',handoffSeal:'handoff-seal',handoffIndex:'handoff-index',
  auditReceipt:'audit-receipt',auditSeal:'audit-seal',sealAnchor:'seal-anchor',
  airgapReceipt:'airgap-receipt',handoffAttestation:'handoff-attestation',
  bundleProof:'bundle-proof',finalSeal:'final-seal',custodyLedger:'custody-ledger'
})[name] + '.js')]));
const commitSha = 'a'.repeat(40), timestamp = '2026-12-29T12:00:00.000Z';
const hash = n => n.toString(16).padStart(64, '0');
function fixture(shared = false) {
  const pairs = {}, publicKeys = {}, evidence = {};
  for (const name of links.NAMES) {
    pairs[name] = shared && name !== links.NAMES[0] ? pairs[links.NAMES[0]] : crypto.generateKeyPairSync('ed25519');
    publicKeys[name] = pairs[name].publicKey;
  }
  const inputs = {
    bundleManifest:{commitSha,sealHash:hash(1),parentHash:hash(0),seq:1,decision:'ok',timestamp},
    handoffSeal:{commitSha,manifestHash:hash(2),recipientHash:hash(3),decision:'ok',timestamp},
    handoffIndex:{commitSha,sealHash:hash(4),auditHash:hash(5),seq:1,decision:'ok',timestamp},
    auditReceipt:{commitSha,indexHash:hash(6),parityScore:1,decision:'ok',timestamp},
    auditSeal:{commitSha,manifestHash:hash(7),receiptHash:hash(8),decision:'seal',timestamp},
    sealAnchor:{commitSha,sealHash:hash(9),seq:1,decision:'ok',timestamp},
    airgapReceipt:{commitSha,anchorHash:hash(10),bundleHash:hash(15),decision:'accept',timestamp},
    handoffAttestation:{commitSha,receiptHash:hash(12),operatorHash:hash(13),decision:'attest',timestamp},
    bundleProof:{commitSha,attestationHash:hash(14),bundleHash:hash(15),decision:'ok',timestamp},
    finalSeal:{commitSha,proofHash:hash(16),bundleHash:hash(15),decision:'seal',timestamp},
    custodyLedger:{commitSha,sealHash:hash(18),seq:1,decision:'ok',timestamp}
  };
  const build = name => { evidence[name] = modules[name].build(inputs[name], pairs[name].privateKey); };
  build('bundleManifest'); inputs.handoffSeal.manifestHash=evidence.bundleManifest.manifestId; build('handoffSeal');
  inputs.handoffIndex.sealHash=evidence.handoffSeal.sealId; build('handoffIndex');
  inputs.auditReceipt.indexHash=evidence.handoffIndex.indexId; build('auditReceipt');
  inputs.auditSeal.manifestHash=evidence.bundleManifest.manifestId; inputs.auditSeal.receiptHash=evidence.auditReceipt.receiptId; build('auditSeal');
  inputs.sealAnchor.sealHash=evidence.auditSeal.sealId; build('sealAnchor');
  inputs.airgapReceipt.anchorHash=evidence.sealAnchor.anchorHash; build('airgapReceipt');
  inputs.handoffAttestation.receiptHash=evidence.airgapReceipt.receiptId; build('handoffAttestation');
  inputs.bundleProof.attestationHash=evidence.handoffAttestation.attestationId; build('bundleProof');
  inputs.finalSeal.proofHash=evidence.bundleProof.proofId; build('finalSeal');
  inputs.custodyLedger.sealHash=evidence.finalSeal.sealId; build('custodyLedger');
  const packet={version:'ReleaseEvidenceSet v1',commitSha,evidence};
  const attestor=crypto.generateKeyPairSync('ed25519');
  return {packet,publicKeys,attestor};
}
test('requires distinct real Ed25519 keys for every artifact role and a separate attestor',()=>{
  const f=fixture(), r=v.assess(f.packet,f.publicKeys,f.attestor.publicKey);
  assert.equal(r.exitCode,0); assert.equal(r.signerCount,11);
  assert.equal(v.assess(f.packet,fixture(true).publicKeys,f.attestor.publicKey).exitCode,1);
  assert.equal(v.assess(f.packet,f.publicKeys,f.publicKeys.bundleManifest).exitCode,1);
});
test('builds and verifies a canonical Ed25519-signed separation attestation',()=>{
  const f=fixture(), input={packet:f.packet,publicKeys:f.publicKeys,timestamp};
  const record=v.build(input,f.attestor.privateKey);
  assert.equal(record.decision,'release');
  assert.equal(v.verify(record,{...input,attestorPublicKey:f.attestor.publicKey}).exitCode,0);
});
test('holds on signer reuse and rejects tampering, wrong attestor, and source drift',()=>{
  const f=fixture(), input={packet:f.packet,publicKeys:f.publicKeys,timestamp};
  const record=v.build(input,f.attestor.privateKey);
  assert.equal(v.verify({...record,decision:'hold'},{...input,attestorPublicKey:f.attestor.publicKey}).reason,'signer_separation_id_mismatch');
  assert.equal(v.verify(record,{...input,attestorPublicKey:crypto.generateKeyPairSync('ed25519').publicKey}).reason,'signer_separation_signature_invalid');
  assert.equal(v.verify(record,{...input,packet:{...f.packet,commitSha:'b'.repeat(40)},attestorPublicKey:f.attestor.publicKey}).reason,'signer_separation_source_mismatch');
});
test('rejects invalid artifact signatures and malformed records',()=>{
  const f=fixture(), packet=structuredClone(f.packet); packet.evidence.custodyLedger.signature='bad';
  assert.equal(v.assess(packet,f.publicKeys,f.attestor.publicKey).exitCode,2);
  assert.equal(v.verify({},{}).exitCode,2);
});
