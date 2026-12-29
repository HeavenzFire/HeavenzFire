'use strict';
const crypto = require('node:crypto');
const FORMAT = 'HeavenzFireSignedReleaseReceipt/v1';
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ID = /^[A-Za-z0-9._:-]{1,128}$/;
function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new TypeError('receipt_number_invalid');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (seen.has(value) || Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError('receipt_array_invalid');
    seen.add(value);
    if (Reflect.ownKeys(value).some(k => k !== 'length' && (typeof k !== 'string' || !/^(0|[1-9][0-9]*)$/.test(k) || Number(k) >= value.length))) throw new TypeError('receipt_array_property_invalid');
    const items = [];
    for (let i = 0; i < value.length; i++) {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d || d.get || d.set) throw new TypeError('receipt_sparse_or_accessor_array');
      items.push(canonical(d.value, seen));
    }
    seen.delete(value);
    return '[' + items.join(',') + ']';
  }
  if (!value || typeof value !== 'object' || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) || seen.has(value)) throw new TypeError('receipt_value_invalid');
  seen.add(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Object.keys(value).sort();
  if (Reflect.ownKeys(value).some(k => typeof k !== 'string' || !descriptors[k].enumerable) ||
      keys.some(k => k === '__proto__' || descriptors[k].get || descriptors[k].set || descriptors[k].value === undefined)) throw new TypeError('receipt_property_invalid');
  const result = '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(descriptors[k].value, seen)).join(',') + '}';
  seen.delete(value);
  return result;
}
function sha256(value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : canonical(value), 'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function edKey(value, type) {
  const key = value && value.type === type ? value : type === 'private' ? crypto.createPrivateKey(value) : crypto.createPublicKey(value);
  if (key.asymmetricKeyType !== 'ed25519' || key.type !== type) throw new TypeError('receipt_ed25519_key_required');
  return key;
}
function publicKeyId(value) {
  const key = value && value.type === 'private' ? crypto.createPublicKey(value) : edKey(value, 'public');
  return sha256(key.export({ type: 'spki', format: 'der' }));
}
function policy(reason) { return { ok: false, decision: 'hold', reason, exitCode: 1 }; }
function invalid(reason) { return { ok: false, decision: 'invalid', reason, exitCode: 2 }; }
function build({ repository, releaseId, sourceCommit, createdAt = Date.now() }, releaseSet, consumptionLedger, privateKey) {
  if (!REPO.test(repository || '') || !ID.test(releaseId || '') || !COMMIT.test(sourceCommit || '') ||
      !Number.isSafeInteger(createdAt) || createdAt < 0 ||
      !releaseSet || typeof releaseSet !== 'object' || Array.isArray(releaseSet) ||
      !consumptionLedger || typeof consumptionLedger !== 'object' || Array.isArray(consumptionLedger)) throw new TypeError('receipt_input_invalid');
  if (releaseSet.repository !== repository || consumptionLedger.repository !== repository) throw new TypeError('receipt_artifact_repository_mismatch');
  const signer = edKey(privateKey, 'private');
  const payload = {
    format: FORMAT, repository, releaseId, sourceCommit, createdAt,
    artifacts: {
      releaseSetSha256: sha256(releaseSet),
      consumptionLedgerSha256: sha256(consumptionLedger)
    },
    signerKeyId: publicKeyId(signer)
  };
  const signature = crypto.sign(null, Buffer.from(FORMAT + '\0' + canonical(payload), 'utf8'), signer).toString('base64url');
  return { payload, signature };
}
function verify(receipt, { publicKey, repository, releaseId, sourceCommit, releaseSet, consumptionLedger } = {}) {
  try {
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
        !receipt.payload || typeof receipt.payload !== 'object' || Array.isArray(receipt.payload) ||
        typeof receipt.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(receipt.signature)) return invalid('receipt_envelope_invalid');
    const p = receipt.payload;
    if (p.format !== FORMAT || !REPO.test(p.repository || '') || !ID.test(p.releaseId || '') ||
        !COMMIT.test(p.sourceCommit || '') || !Number.isSafeInteger(p.createdAt) || p.createdAt < 0 ||
        !p.artifacts || !SHA.test(p.artifacts.releaseSetSha256 || '') ||
        !SHA.test(p.artifacts.consumptionLedgerSha256 || '') || !SHA.test(p.signerKeyId || '') ||
        Object.keys(p).sort().join('|') !== ['artifacts','createdAt','format','releaseId','repository','signerKeyId','sourceCommit'].sort().join('|') ||
        Object.keys(p.artifacts).sort().join('|') !== 'consumptionLedgerSha256|releaseSetSha256') return invalid('receipt_payload_invalid');
    if (p.repository !== repository || p.releaseId !== releaseId || p.sourceCommit !== sourceCommit) return policy('receipt_release_context_mismatch');
    if (!releaseSet || !consumptionLedger || sha256(releaseSet) !== p.artifacts.releaseSetSha256 ||
        sha256(consumptionLedger) !== p.artifacts.consumptionLedgerSha256) return policy('receipt_artifact_digest_mismatch');
    if (!publicKey) return invalid('receipt_public_key_missing');
    const key = edKey(publicKey, 'public');
    if (publicKeyId(key) !== p.signerKeyId) return invalid('receipt_signer_key_id_mismatch');
    const signature = Buffer.from(receipt.signature, 'base64url');
    if (signature.length !== 64 || signature.toString('base64url') !== receipt.signature ||
        !crypto.verify(null, Buffer.from(FORMAT + '\0' + canonical(p), 'utf8'), key, signature)) return invalid('receipt_signature_invalid');
    return { ok: true, decision: 'accept', reason: 'signed_release_receipt_verified', exitCode: 0,
      repository: p.repository, releaseId: p.releaseId, sourceCommit: p.sourceCommit,
      releaseSetSha256: p.artifacts.releaseSetSha256, consumptionLedgerSha256: p.artifacts.consumptionLedgerSha256,
      signerKeyId: p.signerKeyId };
  } catch (error) { return invalid(error.code || error.message || 'receipt_verification_failed'); }
}
module.exports = { FORMAT, canonical, sha256, publicKeyId, build, verify };
