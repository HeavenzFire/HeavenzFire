'use strict';
const crypto = require('node:crypto');
const links = require('./artifact-links.js');
const VERSION = 'SignerSeparationAttestation v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['attestationId','commitSha','artifactChainHash','signerKeyIds','signerCount','attestorKeyId','decision','timestamp']);
function canonical(v) {
  if (v === null || typeof v !== 'object') {
    const s = JSON.stringify(v);
    if (s === undefined || (typeof v === 'number' && !Number.isFinite(v))) throw new TypeError('non_canonical_value');
    return s;
  }
  if (Array.isArray(v)) {
    const a = [];
    for (let i = 0; i < v.length; i++) { if (!Object.prototype.hasOwnProperty.call(v, i)) throw new TypeError('non_canonical_value'); a.push(canonical(v[i])); }
    return '[' + a.join(',') + ']';
  }
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
function sha256(v) { return crypto.createHash('sha256').update(Buffer.isBuffer(v) ? v : Buffer.from(canonical(v), 'utf8')).digest('hex'); }
function keyObject(v, type) {
  const k = v && v.type === type ? v : type === 'private' ? crypto.createPrivateKey(v) : crypto.createPublicKey(v);
  if (k.asymmetricKeyType !== 'ed25519') throw new TypeError('ed25519_key_required');
  return k;
}
function keyId(v) {
  const k = keyObject(v, v && v.type === 'private' ? 'private' : 'public');
  const pub = k.type === 'private' ? crypto.createPublicKey(k) : k;
  return sha256(pub.export({ type: 'spki', format: 'der' }));
}
function outcome(decision, reason, extra = {}) {
  return { ok: decision === 'release', decision, reason, exitCode: decision === 'release' ? 0 : decision === 'hold' ? 1 : 2, ...extra };
}
function assess(packet, publicKeys, attestorPublicKey) {
  if (!packet || typeof packet !== 'object' || Array.isArray(packet) || !COMMIT.test(packet.commitSha || '') ||
      !publicKeys || typeof publicKeys !== 'object' || Array.isArray(publicKeys) ||
      Object.keys(publicKeys).length !== links.NAMES.length || !links.NAMES.every(n => Object.prototype.hasOwnProperty.call(publicKeys, n))) {
    return outcome('invalid', 'signer_separation_inputs_invalid');
  }
  const chain = links.verify(packet, { publicKeys });
  if (chain.exitCode === 2) return outcome('invalid', 'artifact_chain_invalid', { chain });
  const signerKeyIds = {};
  try { for (const name of links.NAMES) signerKeyIds[name] = keyId(publicKeys[name]); }
  catch { return outcome('invalid', 'artifact_signer_key_invalid'); }
  const unique = new Set(Object.values(signerKeyIds));
  let attestorKeyId;
  try { attestorKeyId = keyId(attestorPublicKey); }
  catch { return outcome('invalid', 'attestor_key_invalid'); }
  const separated = unique.size === links.NAMES.length && !unique.has(attestorKeyId);
  if (!separated) return outcome('hold', 'signer_key_separation_policy_failed', {
    signerKeyIds, signerCount: unique.size, attestorKeyId, chain
  });
  if (chain.exitCode === 1) return outcome('hold', 'artifact_chain_contains_hold', {
    signerKeyIds, signerCount: unique.size, attestorKeyId, chain
  });
  return outcome('release', 'artifact_signers_are_independent', {
    signerKeyIds, signerCount: unique.size, attestorKeyId, chain
  });
}
function payload(record) { const { signature, ...unsigned } = record; return Buffer.from(canonical({ version: VERSION, ...unsigned }), 'utf8'); }
function build(input, privateKey) {
  if (!input || !input.packet || !input.publicKeys || !privateKey) throw new TypeError('signer_separation_inputs_missing');
  const privateObject = keyObject(privateKey, 'private');
  const assessment = assess(input.packet, input.publicKeys, crypto.createPublicKey(privateObject));
  if (assessment.exitCode === 2) throw new TypeError('signer_separation_invalid:' + assessment.reason);
  const timestamp = input.timestamp || new Date().toISOString();
  if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) || new Date(timestamp).toISOString() !== timestamp) throw new TypeError('timestamp_invalid');
  const data = {
    commitSha: input.packet.commitSha,
    artifactChainHash: sha256(input.packet),
    signerKeyIds: assessment.signerKeyIds,
    signerCount: assessment.signerCount,
    attestorKeyId: assessment.attestorKeyId,
    decision: assessment.decision,
    timestamp
  };
  const record = { attestationId: sha256(data), ...data };
  return { ...record, signature: crypto.sign(null, payload(record), privateObject).toString('base64') };
}
function verify(record, input) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).sort().join(',') !== [...FIELDS, 'signature'].sort().join(',') ||
      !HASH.test(record.attestationId || '') || !COMMIT.test(record.commitSha || '') ||
      !HASH.test(record.artifactChainHash || '') || !record.signerKeyIds ||
      typeof record.signerKeyIds !== 'object' || Array.isArray(record.signerKeyIds) ||
      !Number.isSafeInteger(record.signerCount) || record.signerCount < 0 ||
      !HASH.test(record.attestorKeyId || '') || !['release', 'hold'].includes(record.decision) ||
      typeof record.timestamp !== 'string' || !Number.isFinite(Date.parse(record.timestamp)) ||
      new Date(record.timestamp).toISOString() !== record.timestamp || typeof record.signature !== 'string') {
    return outcome('invalid', 'signer_separation_schema_invalid');
  }
  const { attestationId, ...data } = record;
  if (attestationId !== sha256(data)) return outcome('invalid', 'signer_separation_id_mismatch');
  if (!input || !input.packet || !input.publicKeys || !input.attestorPublicKey) return outcome('invalid', 'signer_separation_sources_missing');
  try {
    const sig = Buffer.from(record.signature, 'base64');
    if (sig.length !== 64 || sig.toString('base64') !== record.signature ||
        !crypto.verify(null, payload(record), keyObject(input.attestorPublicKey, 'public'), sig)) {
      return outcome('invalid', 'signer_separation_signature_invalid');
    }
  } catch { return outcome('invalid', 'signer_separation_signature_invalid'); }
  if (record.commitSha !== input.packet.commitSha || record.artifactChainHash !== sha256(input.packet)) return outcome('invalid', 'signer_separation_source_mismatch');
  const a = assess(input.packet, input.publicKeys, input.attestorPublicKey);
  if (a.exitCode === 2) return outcome('invalid', 'signer_separation_reassessment_invalid', { assessment: a });
  if (record.decision !== a.decision || record.signerCount !== a.signerCount ||
      canonical(record.signerKeyIds) !== canonical(a.signerKeyIds) || record.attestorKeyId !== a.attestorKeyId) {
    return outcome('invalid', 'signer_separation_assessment_mismatch', { assessment: a });
  }
  return outcome(a.decision, a.reason, { attestationId, commitSha: record.commitSha, signerCount: record.signerCount, assessment: a });
}
module.exports = { VERSION, FIELDS, canonical, sha256, keyId, assess, build, verify };
