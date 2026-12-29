'use strict';
const crypto = require('node:crypto');
const FORMAT = 'HeavenzFireDeploymentPermit v1';
const HASH = /^[a-f0-9]{64}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ENV = /^[a-z][a-z0-9-]{0,31}$/;
const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_TTL = 24 * 60 * 60 * 1000;
function invalid(reason) { return {ok:false,decision:'invalid',reason,exitCode:2}; }
function hold(reason) { return {ok:false,decision:'hold',reason,exitCode:1}; }
function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') { if (!Number.isSafeInteger(value)) throw new TypeError('canonical_number_invalid'); return JSON.stringify(value); }
  if (!value || typeof value !== 'object' || seen.has(value)) throw new TypeError('canonical_value_invalid');
  seen.add(value);
  let out;
  if (Array.isArray(value)) {
    const keys = Reflect.ownKeys(value).filter(k => k !== 'length');
    if (keys.length !== value.length || keys.some(k => typeof k !== 'string' || !/^(0|[1-9][0-9]*)$/.test(k) || Number(k) >= value.length)) throw new TypeError('canonical_array_invalid');
    out = '[' + Array.from({length:value.length}, (_,i) => { const d=Object.getOwnPropertyDescriptor(value,String(i)); if (!d || d.get || d.set) throw new TypeError('canonical_array_invalid'); return canonical(d.value,seen); }).join(',') + ']';
  } else {
    const proto = Object.getPrototypeOf(value), d = Object.getOwnPropertyDescriptors(value), keys = Object.keys(value).sort();
    if (proto !== Object.prototype && proto !== null) throw new TypeError('canonical_object_invalid');
    if (Reflect.ownKeys(value).some(k => typeof k !== 'string' || !d[k].enumerable) || keys.some(k => d[k].get || d[k].set || k === '__proto__')) throw new TypeError('canonical_property_invalid');
    out = '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(d[k].value,seen)).join(',') + '}';
  }
  seen.delete(value);
  return out;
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
function validContext(c) {
  return !!c && typeof c.repository === 'string' && REPO.test(c.repository) &&
    typeof c.releaseSha256 === 'string' && HASH.test(c.releaseSha256) &&
    typeof c.environment === 'string' && ENV.test(c.environment) &&
    typeof c.deploymentId === 'string' && ID.test(c.deploymentId);
}
function payload(record) { const {signature, ...unsigned} = record; return Buffer.from(FORMAT + '\0' + canonical(unsigned)); }
function build(request, privateKey) {
  if (!validContext(request)) throw new TypeError('deployment_permit_context_invalid');
  const now = request.issuedAt === undefined ? Date.now() : request.issuedAt;
  const expires = request.expiresAt === undefined ? now + (request.ttlMs === undefined ? 10 * 60 * 1000 : request.ttlMs) : request.expiresAt;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(expires) || expires <= now || expires - now > MAX_TTL) throw new TypeError('deployment_permit_lifetime_invalid');
  const signer = key(privateKey,'private');
  const unsigned = {format:FORMAT,repository:request.repository,releaseSha256:request.releaseSha256,
    environment:request.environment,deploymentId:request.deploymentId,permitId:crypto.randomBytes(16).toString('hex'),
    issuedAt:now,expiresAt:expires,signerKeyId:keyId(signer)};
  return Object.freeze({...unsigned,signature:crypto.sign(null,payload(unsigned),signer).toString('base64')});
}
function verify(record, {expected, publicKey, now = Date.now(), consumedPermitIds = []} = {}) {
  try {
    const fields = ['deploymentId','environment','expiresAt','format','issuedAt','permitId','releaseSha256','repository','signature','signerKeyId'];
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
      Object.keys(record).sort().join('|') !== fields.sort().join('|') || record.format !== FORMAT ||
      !validContext(record) || !/^[a-f0-9]{32}$/.test(record.permitId || '') ||
      !HASH.test(record.signerKeyId || '') || !Number.isSafeInteger(record.issuedAt) ||
      !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= record.issuedAt ||
      record.expiresAt - record.issuedAt > MAX_TTL || typeof record.signature !== 'string') return invalid('deployment_permit_schema_invalid');
    if (!publicKey || !expected || !validContext(expected) || !Number.isSafeInteger(now) || !Array.isArray(consumedPermitIds) ||
      consumedPermitIds.some(x => typeof x !== 'string')) return invalid('deployment_permit_verification_sources_invalid');
    const pub = key(publicKey,'public'), sig = Buffer.from(record.signature,'base64');
    if (sig.length !== 64 || sig.toString('base64') !== record.signature || keyId(pub) !== record.signerKeyId ||
      !crypto.verify(null,payload(record),pub,sig)) return invalid('deployment_permit_signature_invalid');
    for (const field of ['repository','releaseSha256','environment','deploymentId']) {
      if (record[field] !== expected[field]) return hold('deployment_permit_context_mismatch:' + field);
    }
    if (now < record.issuedAt) return hold('deployment_permit_not_yet_valid');
    if (now >= record.expiresAt) return hold('deployment_permit_expired');
    if (consumedPermitIds.includes(record.permitId)) return hold('deployment_permit_replayed');
    return {ok:true,decision:'accept',reason:'deployment_permit_verified',exitCode:0,
      permitId:record.permitId,expiresAt:record.expiresAt,signerKeyId:record.signerKeyId};
  } catch (e) { return invalid(e.code || e.message || 'deployment_permit_verification_failed'); }
}
module.exports = {FORMAT,MAX_TTL,canonical,keyId,build,verify};
