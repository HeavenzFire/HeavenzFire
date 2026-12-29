'use strict';
const crypto = require('node:crypto');
const FORMAT = 'HeavenzFireBuildProvenance v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const FIELDS = Object.freeze(['format','repository','ref','commitSha','workflow','runId','runAttempt','artifactSha256','artifactSize','builderKeyId','timestamp','signature']);
function fail(code) { const e = new TypeError(code); e.code = code; throw e; }
function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') { if (!Number.isSafeInteger(value)) fail('canonical_number_invalid'); return JSON.stringify(value); }
  if (typeof value !== 'object' || seen.has(value)) fail('canonical_value_invalid');
  seen.add(value);
  let out;
  if (Array.isArray(value)) {
    const keys = Reflect.ownKeys(value).filter(k => k !== 'length');
    if (keys.length !== value.length || keys.some(k => typeof k !== 'string' || !/^(0|[1-9][0-9]*)$/.test(k) || Number(k) >= value.length)) fail('canonical_array_invalid');
    out = '[' + Array.from({length:value.length}, (_,i) => { const d=Object.getOwnPropertyDescriptor(value,String(i)); if (!d || d.get || d.set) fail('canonical_array_invalid'); return canonical(d.value,seen); }).join(',') + ']';
  } else {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) fail('canonical_object_invalid');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(value).sort();
    if (Reflect.ownKeys(value).some(k => typeof k !== 'string' || !descriptors[k].enumerable) || keys.some(k => descriptors[k].get || descriptors[k].set || k === '__proto__')) fail('canonical_property_invalid');
    out = '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(descriptors[k].value, seen)).join(',') + '}';
  }
  seen.delete(value);
  return out;
}
function digest(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function key(v, type) { const k = v && v.type === type ? v : type === 'private' ? crypto.createPrivateKey(v) : crypto.createPublicKey(v); if (k.asymmetricKeyType !== 'ed25519') fail('ed25519_key_required'); return k; }
function keyId(v) { const k = key(v, v && v.type === 'private' ? 'private' : 'public'); const pub = k.type === 'private' ? crypto.createPublicKey(k) : k; return digest(pub.export({type:'spki',format:'der'})); }
function validateContext(c) {
  if (!c || typeof c !== 'object' || !REPO.test(c.repository || '') || typeof c.ref !== 'string' || !c.ref || c.ref.length > 512 ||
      !COMMIT.test(c.commitSha || '') || typeof c.workflow !== 'string' || !c.workflow || c.workflow.length > 256 ||
      !Number.isSafeInteger(c.runId) || c.runId <= 0 || !Number.isSafeInteger(c.runAttempt) || c.runAttempt <= 0) fail('build_provenance_context_invalid');
}
function payload(record) { const {signature, ...unsigned} = record; return Buffer.from(FORMAT + '\0' + canonical(unsigned), 'utf8'); }
function build({context, artifactBytes, timestamp}, privateKey) {
  validateContext(context);
  if (!Buffer.isBuffer(artifactBytes) || artifactBytes.length === 0) fail('artifact_bytes_required');
  const signer = key(privateKey, 'private');
  const time = timestamp || new Date().toISOString();
  if (typeof time !== 'string' || !Number.isFinite(Date.parse(time)) || new Date(time).toISOString() !== time) fail('timestamp_invalid');
  const record = {format:FORMAT, ...context, artifactSha256:digest(artifactBytes), artifactSize:artifactBytes.length, builderKeyId:keyId(signer), timestamp:time};
  return Object.freeze({...record, signature:crypto.sign(null,payload(record),signer).toString('base64')});
}
function outcome(ok, reason, extra={}) { return {ok, decision:ok?'accept':'hold', reason, exitCode:ok?0:1, ...extra}; }
function verify(record, {context, artifactBytes, publicKey}={}) {
  try {
    if (!record || typeof record !== 'object' || Array.isArray(record) || Object.keys(record).sort().join('|') !== [...FIELDS].sort().join('|') ||
        record.format !== FORMAT || !HASH.test(record.artifactSha256 || '') || !HASH.test(record.builderKeyId || '') ||
        !Number.isSafeInteger(record.artifactSize) || record.artifactSize <= 0 || typeof record.timestamp !== 'string' ||
        !Number.isFinite(Date.parse(record.timestamp)) || new Date(record.timestamp).toISOString() !== record.timestamp ||
        typeof record.signature !== 'string') return {ok:false,decision:'invalid',reason:'provenance_schema_invalid',exitCode:2};
    validateContext(record);
    if (!context || !Buffer.isBuffer(artifactBytes) || !publicKey) return {ok:false,decision:'invalid',reason:'provenance_sources_missing',exitCode:2};
    validateContext(context);
    const signature = Buffer.from(record.signature,'base64'), pub = key(publicKey,'public');
    if (signature.length !== 64 || signature.toString('base64') !== record.signature || keyId(pub) !== record.builderKeyId ||
        !crypto.verify(null,payload(record),pub,signature)) return {ok:false,decision:'invalid',reason:'provenance_signature_invalid',exitCode:2};
    const expected = Object.fromEntries(['repository','ref','commitSha','workflow','runId','runAttempt'].map(k=>[k,context[k]]));
    const actual = Object.fromEntries(Object.keys(expected).map(k=>[k,record[k]]));
    if (canonical(expected) !== canonical(actual) || record.artifactSize !== artifactBytes.length || record.artifactSha256 !== digest(artifactBytes)) return outcome(false,'provenance_source_mismatch');
    return outcome(true,'build_provenance_verified',{commitSha:record.commitSha,artifactSha256:record.artifactSha256,builderKeyId:record.builderKeyId});
  } catch (e) { return {ok:false,decision:'invalid',reason:e.code || 'provenance_verification_failed',exitCode:2}; }
}
module.exports = {FORMAT,canonical,digest,keyId,build,verify};
