'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const custody = require('../../src/core/external-root-custody.js');
const links = require('../../src/core/artifact-links.js');
const modules = {
  bundleManifest: require('../../src/core/bundle-manifest.js'), handoffSeal: require('../../src/core/handoff-seal.js'),
  handoffIndex: require('../../src/core/handoff-index.js'), auditReceipt: require('../../src/core/audit-receipt.js'),
  auditSeal: require('../../src/core/audit-seal.js'), sealAnchor: require('../../src/core/seal-anchor.js'),
  airgapReceipt: require('../../src/core/airgap-receipt.js'), handoffAttestation: require('../../src/core/handoff-attestation.js'),
  bundleProof: require('../../src/core/bundle-proof.js'), finalSeal: require('../../src/core/final-seal.js'),
  custodyLedger: require('../../src/core/custody-ledger.js')
};
const commitSha = 'a'.repeat(40), timestamp = '2026-12-29T12:00:00.000Z';
const hash = n => n.toString(16).padStart(64, '0');
function fixture() {
  const keys = {}, publicKeys = {}, evidence = {};
  for (const name of links.NAMES) {
    keys[name] = crypto.generateKeyPairSync('ed25519');
    publicKeys[name] = keys[name].publicKey.export({ type: 'spki', format: 'pem' }).toString();
  }
  const input = {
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
  const build = name => { evidence[name] = modules[name].build(input[name], keys[name].privateKey); };
  build('bundleManifest');
  input.handoffSeal.manifestHash = evidence.bundleManifest.manifestId; build('handoffSeal');
  input.handoffIndex.sealHash = evidence.handoffSeal.sealId; build('handoffIndex');
  input.auditReceipt.indexHash = evidence.handoffIndex.indexId; build('auditReceipt');
  input.auditSeal.manifestHash = evidence.bundleManifest.manifestId; input.auditSeal.receiptHash = evidence.auditReceipt.receiptId; build('auditSeal');
  input.sealAnchor.sealHash = evidence.auditSeal.sealId; build('sealAnchor');
  input.airgapReceipt.anchorHash = evidence.sealAnchor.anchorHash; input.airgapReceipt.bundleHash = hash(15); build('airgapReceipt');
  input.handoffAttestation.receiptHash = evidence.airgapReceipt.receiptId; build('handoffAttestation');
  input.bundleProof.attestationHash = evidence.handoffAttestation.attestationId; input.bundleProof.bundleHash = hash(15); build('bundleProof');
  input.finalSeal.proofHash = evidence.bundleProof.proofId; input.finalSeal.bundleHash = hash(15); build('finalSeal');
  input.custodyLedger.sealHash = evidence.finalSeal.sealId; build('custodyLedger');
  const packet = { version: 'ReleaseEvidenceSet v1', commitSha, evidence };
  const root = { artifact: 'bundleManifest', commitSha, rootHash: evidence.bundleManifest.manifestId };
  const signer = crypto.generateKeyPairSync('ed25519');
  return { packet, root, publicKeys, publicKey: signer.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: signer.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}
test('builds and verifies custody against an independently supplied external root', () => {
  const f = fixture(), record = custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp });
  const result = custody.verify(record, f.packet, f.root, { publicKey: f.publicKey, publicKeys: f.publicKeys });
  assert.equal(result.exitCode, 0); assert.equal(result.decision, 'accept'); assert.equal(result.rootHash, f.root.rootHash);
});
test('rejects a different external root even when the custody signature is valid', () => {
  const f = fixture(), record = custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp });
  assert.equal(custody.verify(record, f.packet, { ...f.root, rootHash: hash(999) }, { publicKey: f.publicKey, publicKeys: f.publicKeys }).exitCode, 2);
});
test('rejects a missing external root and a first artifact that does not match it', () => {
  const f = fixture(), record = custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp });
  assert.equal(custody.verify(record, f.packet, null, { publicKey: f.publicKey, publicKeys: f.publicKeys }).exitCode, 2);
  const changed = structuredClone(f.packet); changed.evidence.bundleManifest.manifestId = hash(888);
  assert.equal(custody.verify(record, changed, f.root, { publicKey: f.publicKey, publicKeys: f.publicKeys }).exitCode, 2);
});
test('rejects altered custody signatures and altered chain contents', () => {
  const f = fixture(), record = custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp });
  assert.equal(custody.verify({ ...record, signature: 'bad' }, f.packet, f.root, { publicKey: f.publicKey, publicKeys: f.publicKeys }).exitCode, 2);
  const changed = structuredClone(f.packet); changed.evidence.finalSeal.signature = 'bad';
  assert.equal(custody.verify(record, changed, f.root, { publicKey: f.publicKey, publicKeys: f.publicKeys }).exitCode, 2);
});
test('CLI returns exit codes 0, 1, and 2 for accept, hold, and invalid', () => {
  const f = fixture(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-root-'));
  try {
    const file = (name, value) => { const p = path.join(dir, name); fs.writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value)); return p; };
    const privateFile = file('private.pem', f.privateKey), publicFile = file('public.pem', f.publicKey);
    const keysFile = file('keys.json', f.publicKeys), packetFile = file('packet.json', f.packet), rootFile = file('root.json', f.root);
    const record = custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp });
    const recordFile = file('custody.json', record), holdFile = file('hold.json', custody.build(f.packet, f.root, f.privateKey, { publicKeys: f.publicKeys, timestamp, decision: 'hold' }));
    const cli = path.resolve(__dirname, 'external-root.cjs');
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(run('build', packetFile, rootFile, privateFile, keysFile, path.join(dir, 'built.json')).status, 0);
    assert.equal(run('verify', recordFile, packetFile, rootFile, publicFile, keysFile).status, 0);
    assert.equal(run('verify', holdFile, packetFile, rootFile, publicFile, keysFile).status, 1);
    assert.equal(run('verify', recordFile, packetFile, file('wrong-root.json', { ...f.root, rootHash: hash(123) }), publicFile, keysFile).status, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
