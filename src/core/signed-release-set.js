'use strict';
const crypto = require('node:crypto');
const FORMAT = 'HeavenzFireSignedReleaseSet v1';
const HASH = /^[a-f0-9]{64}$/;
const NAME = /^(?!\/)(?!.*\\)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;
function invalid(reason) { return {ok:false,decision:'invalid',reason,exitCode:2}; }
function hold(reason) { return {ok:false,decision:'hold',reason,exitCode:1}; }
function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') { if (!Number.isSafeInteger(value)) throw new TypeError('canonical_number_invalid'); return JSON.stringify(value); }
  if (!value || typeof value !== 'object' || seen.has(value)) throw new TypeError('canonical_value_invalid');
  seen.add(value);
  let result;
  if (Array.isArray(value)) result = '[' + value.map(v => canonical(v, seen)).join(',') + ']';
  else {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new TypeError('canonical_object_invalid');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(value).sort();
    if (Reflect.ownKeys(value).some(k => typeof k !== 'string' || !descriptors[k].enumerable) || keys.some(k => descriptors[k].get || descriptors[k].set || k === '__proto__')) throw new TypeError('canonical_property_invalid');
    result = '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(descriptors[k].value, seen)).join(',') + '}';
  }
  seen.delete(value);
  return result;
}
function key(value, type) {
  const k = value && value.type === type ? value : type === 'private' ? crypto.createPrivateKey(value) : crypto.createPublicKey(value);
  if (k.asymmetricKeyType !== 'ed25519') throw new TypeError('ed25519_key_required');
  return k;
}
function keyId(value) {
  const k = key(value, value && value.type === 'private' ? 'private' : 'public');
  const pub = k.type === 'private' ? crypto.createPublicKey(k) : k;
  return crypto.createHash('sha256').update(pub.export({type:'spki',format:'der'})).digest('hex');
}
function digest(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function validName(name) { return typeof name === 'string' && name.length <= 240 && NAME.test(name) && name.split('/').every(x => x && x !== '.' && x !== '..'); }
function payload(manifest) {
  const {signature, ...unsigned} = manifest;
  return Buffer.from(FORMAT + '\0' + canonical(unsigned), 'utf8');
}
function build({artifacts, timestamp = new Date().toISOString()}, privateKey) {
  if (!Array.isArray(artifacts) || artifacts.length === 0 || artifacts.length > 1000) throw new TypeError('release_artifacts_invalid');
  const seen = new Set();
  const entries = artifacts.map(item => {
    if (!item || !validName(item.name) || seen.has(item.name) || !Buffer.isBuffer(item.bytes) || item.bytes.length === 0) throw new TypeError('release_artifact_invalid');
    seen.add(item.name);
    return {name:item.name,sha256:digest(item.bytes),size:item.bytes.length};
  }).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) || new Date(timestamp).toISOString() !== timestamp) throw new TypeError('release_timestamp_invalid');
  const signer = key(privateKey, 'private');
  const unsigned = {format:FORMAT,timestamp,builderKeyId:keyId(signer),artifactCount:entries.length,artifacts:entries};
  return Object.freeze({...unsigned,signature:crypto.sign(null,payload(unsigned),signer).toString('base64')});
}
function verify(manifest, {artifactBytesByName, publicKey} = {}) {
  try {
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
        Object.keys(manifest).sort().join('|') !== ['artifactCount','artifacts','builderKeyId','format','signature','timestamp'].sort().join('|') ||
        manifest.format !== FORMAT || !HASH.test(manifest.builderKeyId || '') ||
        !Number.isSafeInteger(manifest.artifactCount) || manifest.artifactCount < 1 ||
        !Array.isArray(manifest.artifacts) || manifest.artifacts.length !== manifest.artifactCount ||
        typeof manifest.timestamp !== 'string' || !Number.isFinite(Date.parse(manifest.timestamp)) ||
        new Date(manifest.timestamp).toISOString() !== manifest.timestamp || typeof manifest.signature !== 'string') return invalid('release_manifest_schema_invalid');
    const names = new Set();
    let previous = '';
    for (const entry of manifest.artifacts) {
      if (!entry || Object.keys(entry).sort().join('|') !== 'name|sha256|size' ||
          !validName(entry.name) || names.has(entry.name) || entry.name <= previous ||
          !HASH.test(entry.sha256 || '') || !Number.isSafeInteger(entry.size) || entry.size <= 0) return invalid('release_manifest_entry_invalid');
      names.add(entry.name); previous = entry.name;
    }
    if (!artifactBytesByName || typeof artifactBytesByName !== 'object' || !publicKey) return invalid('release_verification_sources_missing');
    const pub = key(publicKey, 'public');
    const sig = Buffer.from(manifest.signature, 'base64');
    if (sig.length !== 64 || sig.toString('base64') !== manifest.signature ||
        keyId(pub) !== manifest.builderKeyId || !crypto.verify(null,payload(manifest),pub,sig)) return invalid('release_signature_invalid');
    for (const entry of manifest.artifacts) {
      const bytes = artifactBytesByName[entry.name];
      if (!Buffer.isBuffer(bytes)) return hold('release_artifact_missing:' + entry.name);
      if (bytes.length !== entry.size || digest(bytes) !== entry.sha256) return hold('release_artifact_mismatch:' + entry.name);
    }
    return {ok:true,decision:'accept',reason:'signed_release_set_verified',exitCode:0,artifactCount:manifest.artifactCount,builderKeyId:manifest.builderKeyId};
  } catch (e) { return invalid(e.code || e.message || 'release_verification_failed'); }
}
module.exports = {FORMAT,canonical,digest,keyId,build,verify,validName};
