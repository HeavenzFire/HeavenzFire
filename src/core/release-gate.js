'use strict';

const { verifyLinks } = require('./artifact-links.js');
const COMMIT = /^[a-f0-9]{40}$/;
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

function outcome(decision, reason, details = {}) {
  return { ok: decision === 'release', decision, reason, exitCode: decision === 'release' ? 0 : decision === 'hold' ? 1 : 2, ...details };
}
function exactKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort(), wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, i) => key === wanted[i]);
}
function verify(packet, options = {}) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
      packet.version !== 'ReleaseEvidenceSet v1' || !COMMIT.test(packet.commitSha || '') ||
      !exactKeys(packet.evidence, NAMES) || !exactKeys(options.publicKeys, NAMES)) {
    return outcome('invalid', 'release_evidence_set_schema_invalid');
  }
  const results = {};
  let held = false;
  for (const name of NAMES) {
    const artifact = packet.evidence[name];
    if (!artifact || typeof artifact !== 'object' || artifact.commitSha !== packet.commitSha) {
      results[name] = { decision: 'invalid', reason: 'release_commit_mismatch', exitCode: 2 };
      return outcome('invalid', 'release_evidence_invalid', { results });
    }
    const result = TYPES[name].verify(artifact, { publicKey: options.publicKeys[name] });
    results[name] = { decision: result.decision, reason: result.reason, exitCode: result.exitCode };
    if (result.exitCode === 2) return outcome('invalid', 'release_evidence_invalid', { results });
    if (result.exitCode === 1) held = true;
  }
  const links = verifyLinks(packet);
  if (links.exitCode === 2) return outcome('invalid', 'release_artifact_linkage_invalid', { commitSha: packet.commitSha, verified: NAMES.length, results, links });
  return held
    ? outcome('hold', 'release_evidence_contains_hold', { commitSha: packet.commitSha, verified: NAMES.length, results, links })
    : outcome('release', 'release_evidence_verified', { commitSha: packet.commitSha, verified: NAMES.length, results, links });
}
module.exports = { VERSION: 'ReleaseEvidenceSet v1', NAMES, verify };
