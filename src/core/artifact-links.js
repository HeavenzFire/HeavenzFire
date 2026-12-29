'use strict';

const TYPES = Object.freeze({
  bundleManifest: require('./bundle-manifest.js'),
  handoffSeal: require('./handoff-seal.js'),
  handoffIndex: require('./handoff-index.js'),
  auditReceipt: require('./audit-receipt.js'),
  auditSeal: require('./audit-seal.js'),
  sealAnchor: require('./seal-anchor.js'),
  airgapReceipt: require('./airgap-receipt.js'),
  handoffAttestation: require('./handoff-attestation.js'),
  bundleProof: require('./bundle-proof.js'),
  finalSeal: require('./final-seal.js'),
  custodyLedger: require('./custody-ledger.js')
});
const NAMES = Object.freeze(Object.keys(TYPES));
const LINKS = Object.freeze([
  ['handoffSeal', 'manifestHash', 'bundleManifest', 'manifestId'],
  ['handoffIndex', 'sealHash', 'handoffSeal', 'sealId'],
  ['auditReceipt', 'indexHash', 'handoffIndex', 'indexId'],
  ['auditSeal', 'manifestHash', 'bundleManifest', 'manifestId'],
  ['auditSeal', 'receiptHash', 'auditReceipt', 'receiptId'],
  ['sealAnchor', 'sealHash', 'auditSeal', 'sealId'],
  ['airgapReceipt', 'anchorHash', 'sealAnchor', 'anchorHash'],
  ['handoffAttestation', 'receiptHash', 'airgapReceipt', 'receiptId'],
  ['bundleProof', 'attestationHash', 'handoffAttestation', 'attestationId'],
  ['finalSeal', 'proofHash', 'bundleProof', 'proofId'],
  ['custodyLedger', 'sealHash', 'finalSeal', 'sealId']
]);

function outcome(decision, reason, extra = {}) {
  return { ok: decision === 'release', decision, reason,
    exitCode: decision === 'release' ? 0 : decision === 'hold' ? 1 : 2, ...extra };
}
function verifyLinks(packet) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
      !packet.evidence || typeof packet.evidence !== 'object' || Array.isArray(packet.evidence)) {
    return outcome('invalid', 'artifact_link_packet_invalid');
  }
  const evidence = packet.evidence;
  if (!/^[a-f0-9]{40}$/.test(packet.commitSha || '') ||
      !NAMES.every(name => evidence[name].commitSha === packet.commitSha)) {
    return outcome('invalid', 'artifact_link_commit_mismatch');
  }
  for (const name of NAMES) {
    if (!evidence[name] || typeof evidence[name] !== 'object' || Array.isArray(evidence[name])) {
      return outcome('invalid', 'artifact_link_missing', { artifact: name });
    }
  }
  const failures = [];
  for (const [child, field, parent, parentField] of LINKS) {
    const actual = evidence[child][field];
    const expected = evidence[parent][parentField];
    if (typeof actual !== 'string' || !/^[a-f0-9]{64}$/.test(actual) ||
        typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected) || actual !== expected) {
      failures.push({ artifact: child, field, expectedFrom: parent + '.' + parentField });
    }
  }
  const bundleHashes = ['airgapReceipt', 'bundleProof', 'finalSeal'].map(name => evidence[name].bundleHash);
  if (!bundleHashes.every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) ||
      !bundleHashes.every(value => value === bundleHashes[0])) {
    failures.push({ artifact: 'bundleHash', expectedFrom: 'airgapReceipt.bundleHash' });
  }
  if (failures.length) return outcome('invalid', 'artifact_link_mismatch', { failures });
  return outcome('release', 'artifact_links_verified', { linksVerified: LINKS.length + 1 });
}
function verify(packet, options = {}) {
  if (!options.publicKeys || typeof options.publicKeys !== 'object' || Array.isArray(options.publicKeys) ||
      Object.keys(options.publicKeys).length !== NAMES.length ||
      !NAMES.every(name => Object.prototype.hasOwnProperty.call(options.publicKeys, name))) {
    return outcome('invalid', 'artifact_link_public_keys_missing');
  }
  let held = false;
  const signatures = {};
  for (const name of NAMES) {
    const artifact = packet && packet.evidence && packet.evidence[name];
    if (!artifact) return outcome('invalid', 'artifact_link_missing', { artifact: name });
    const result = TYPES[name].verify(artifact, { publicKey: options.publicKeys[name] });
    signatures[name] = { decision: result.decision, reason: result.reason, exitCode: result.exitCode };
    if (result.exitCode === 2) return outcome('invalid', 'artifact_signature_invalid', { artifact: name, signatures });
    if (result.exitCode === 1) held = true;
  }
  const linked = verifyLinks(packet);
  if (linked.exitCode === 2) return { ...linked, signatures };
  if (held) return outcome('hold', 'artifact_chain_contains_hold', { signatures, linksVerified: linked.linksVerified });
  return outcome('release', 'artifact_chain_verified', { signatures, linksVerified: linked.linksVerified });
}
module.exports = { VERSION: 'ReleaseArtifactLinks v1', NAMES, LINKS, verifyLinks, verify };
