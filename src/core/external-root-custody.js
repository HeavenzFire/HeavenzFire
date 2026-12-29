'use strict';

const crypto = require('node:crypto');
const links = require('./artifact-links.js');
const VERSION = 'ExternalRootCustody v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['custodyId', 'commitSha', 'rootArtifact', 'rootHash', 'chainHash', 'decision', 'timestamp']);
function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('non_canonical_value');
    return encoded;
  }
  if (Array.isArray(value)) {
    const parts = [];
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) throw new TypeError('non_canonical_value');
      parts.push(canonical(value[i]));
    }
    return '[' + parts.join(',') + ']';
  }
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function outcome(decision, reason, extra = {}) {
  return { ok: decision === 'accept', decision, reason, exitCode: decision === 'accept' ? 0 : decision === 'hold' ? 1 : 2, ...extra };
}
function validRoot(root) {
  return !!root && typeof root === 'object' && !Array.isArray(root) &&
    Object.keys(root).sort().join(',') === 'artifact,commitSha,rootHash' &&
    root.artifact === 'bundleManifest' && COMMIT.test(root.commitSha || '') && HASH.test(root.rootHash || '');
}
function rootMatches(packet, root) {
  return validRoot(root) && packet && packet.version === 'ReleaseEvidenceSet v1' &&
    packet.commitSha === root.commitSha && packet.evidence && packet.evidence.bundleManifest &&
    packet.evidence.bundleManifest.manifestId === root.rootHash;
}
function unsigned(record) { const { signature, ...value } = record; return value; }
function payload(record) { return Buffer.from(canonical({ version: VERSION, ...unsigned(record) }), 'utf8'); }
function identity(input) {
  return { commitSha: input.commitSha, rootArtifact: input.rootArtifact, rootHash: input.rootHash,
    chainHash: input.chainHash, decision: input.decision, timestamp: input.timestamp };
}
function validMetadata(input) {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha || '') && input.rootArtifact === 'bundleManifest' &&
    HASH.test(input.rootHash || '') && HASH.test(input.chainHash || '') &&
    ['accept', 'hold'].includes(input.decision) && typeof input.timestamp === 'string' &&
    Number.isFinite(Date.parse(input.timestamp));
}
function build(packet, trustedRoot, privateKey, options = {}) {
  if (!rootMatches(packet, trustedRoot)) throw new TypeError('external_trusted_root_missing_or_mismatch');
  const chain = links.verify(packet, { publicKeys: options.publicKeys });
  if (chain.exitCode === 2) throw new TypeError('release_artifact_chain_not_verified:' + chain.reason);
  if (!privateKey) throw new TypeError('private_key_required');
  const input = { commitSha: packet.commitSha, rootArtifact: trustedRoot.artifact, rootHash: trustedRoot.rootHash,
    chainHash: sha256(packet), decision: options.decision || (chain.exitCode === 1 ? 'hold' : 'accept'), timestamp: options.timestamp || new Date().toISOString() };
  if (!validMetadata(input)) throw new TypeError('external_root_custody_metadata_invalid');
  const base = identity(input), record = { custodyId: sha256(base), ...base };
  const key = privateKey.type === 'private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('private_key_must_be_ed25519');
  return { ...record, signature: crypto.sign(null, payload(record), key).toString('base64') };
}
function verifySignature(record, publicKey) {
  try {
    if (!record || typeof record.signature !== 'string' || !publicKey) return false;
    const signature = Buffer.from(record.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== record.signature) return false;
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType === 'ed25519' && crypto.verify(null, payload(record), key, signature);
  } catch { return false; }
}
function verify(record, packet, trustedRoot, options = {}) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).sort().join(',') !== [...FIELDS].sort().join(',') ||
      !validMetadata(record) || !HASH.test(record.custodyId || '') || typeof record.signature !== 'string') {
    return outcome('invalid', 'external_root_custody_schema_invalid');
  }
  const base = identity(record);
  if (record.custodyId !== sha256(base)) return outcome('invalid', 'external_root_custody_id_mismatch');
  if (!verifySignature(record, options.publicKey)) return outcome('invalid', 'external_root_custody_signature_invalid');
  if (!validRoot(trustedRoot)) return outcome('invalid', 'external_trusted_root_missing_or_invalid');
  if (!rootMatches(packet, trustedRoot) || record.rootArtifact !== trustedRoot.artifact ||
      record.rootHash !== trustedRoot.rootHash || record.commitSha !== trustedRoot.commitSha) {
    return outcome('invalid', 'external_trusted_root_mismatch');
  }
  if (record.chainHash !== sha256(packet)) return outcome('invalid', 'external_root_chain_hash_mismatch');
  const chain = links.verify(packet, { publicKeys: options.publicKeys });
  if (chain.exitCode === 2) return outcome('invalid', 'external_root_release_chain_invalid', { chain });
  if (chain.exitCode === 1 || record.decision === 'hold') return outcome('hold', 'external_root_custody_hold', { chain });
  return outcome('accept', 'external_root_custody_verified', { custodyId: record.custodyId,
    commitSha: record.commitSha, rootArtifact: record.rootArtifact, rootHash: record.rootHash, chainHash: record.chainHash, chain });
}
module.exports = { VERSION, FIELDS, canonical, sha256, build, verifySignature, verify };
