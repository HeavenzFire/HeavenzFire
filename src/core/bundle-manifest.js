'use strict';

const crypto = require('node:crypto');
const VERSION = 'BundleManifest v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['manifestId','commitSha','sealHash','parentHash','seq','decision','timestamp']);

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('non_canonical_value');
    return encoded;
  }
  if (Array.isArray(value)) {
    const parts = [];
    for (let i=0;i<value.length;i+=1) {
      if (!Object.prototype.hasOwnProperty.call(value,i)) throw new TypeError('non_canonical_value');
      parts.push(canonical(value[i]));
    }
    return '['+parts.join(',')+']';
  }
  return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
function sha256(value) {
  return crypto.createHash('sha256').update(Buffer.isBuffer(value)?value:Buffer.from(canonical(value),'utf8')).digest('hex');
}
function identityPayload(input) {
  return {commitSha:input.commitSha,sealHash:input.sealHash,parentHash:input.parentHash,seq:input.seq,decision:input.decision,timestamp:input.timestamp};
}
function unsignedPayload(manifest) { const {signature,...unsigned}=manifest; return unsigned; }
function canonicalPayload(manifest) { return Buffer.from(canonical({version:VERSION,...unsignedPayload(manifest)}),'utf8'); }
function validMetadata(input) {
  return !!input && typeof input==='object' && !Array.isArray(input) &&
    COMMIT.test(input.commitSha||'') && HASH.test(input.sealHash||'') && HASH.test(input.parentHash||'') &&
    Number.isSafeInteger(input.seq) && input.seq>0 &&
    ['ok','hold'].includes(input.decision) &&
    typeof input.timestamp==='string' && Number.isFinite(Date.parse(input.timestamp));
}
function build(input, privateKey) {
  if (!validMetadata(input)) throw new TypeError('bundle_manifest_metadata_invalid');
  const identity=identityPayload(input);
  const payload={manifestId:sha256(identity),...identity};
  const key=privateKey && privateKey.type==='private' ? privateKey : crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType!=='ed25519') throw new TypeError('private_key_must_be_ed25519');
  return {...payload,signature:crypto.sign(null,canonicalPayload(payload),key).toString('base64')};
}
function verifySignature(manifest, publicKey) {
  try {
    if (!manifest || typeof manifest.signature!=='string' || !publicKey) return false;
    const signature=Buffer.from(manifest.signature,'base64');
    if (signature.length!==64 || signature.toString('base64')!==manifest.signature) return false;
    const key=publicKey.type==='public' ? publicKey : crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType==='ed25519' && crypto.verify(null,canonicalPayload(manifest),key,signature);
  } catch { return false; }
}
function outcome(decision,reason,extra={}) {
  return {ok:decision==='ok',decision,reason,exitCode:decision==='ok'?0:decision==='hold'?1:2,...extra};
}
function verify(manifest,options={}) {
  if (!manifest || typeof manifest!=='object' || Array.isArray(manifest)) return outcome('invalid','bundle_manifest_schema_invalid');
  const keys=Object.keys(manifest).sort(), expected=[...FIELDS,'signature'].sort();
  if (keys.length!==expected.length || !keys.every((key,i)=>key===expected[i]) ||
      typeof manifest.manifestId!=='string' || !HASH.test(manifest.manifestId) ||
      !validMetadata(manifest) || typeof manifest.signature!=='string') return outcome('invalid','bundle_manifest_schema_invalid');
  if (manifest.manifestId!==sha256(identityPayload(manifest))) return outcome('invalid','bundle_manifest_hash_mismatch');
  if (!verifySignature(manifest,options.publicKey)) return outcome('invalid','bundle_manifest_signature_invalid');
  const details={manifestId:manifest.manifestId,commitSha:manifest.commitSha,sealHash:manifest.sealHash,parentHash:manifest.parentHash,seq:manifest.seq};
  if (manifest.decision==='hold') return outcome('hold','bundle_manifest_hold',details);
  return outcome('ok','bundle_manifest_verified',details);
}
module.exports={VERSION,FIELDS,canonical,sha256,canonicalPayload,build,verifySignature,verify};
