'use strict';
const crypto = require('node:crypto');
const VERSION = 'HeavenzFireDeploymentConsumptionLedger v1';
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
function canonical(v) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') { if (!Number.isSafeInteger(v)) throw new TypeError('ledger_number_invalid'); return JSON.stringify(v); }
  if (Array.isArray(v)) return '[' + v.map(x => canonical(x)).join(',') + ']';
  if (!v || typeof v !== 'object' || (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)) throw new TypeError('ledger_value_invalid');
  const d = Object.getOwnPropertyDescriptors(v), keys = Object.keys(v).sort();
  if (Reflect.ownKeys(v).some(k => typeof k !== 'string' || !d[k].enumerable) || keys.some(k => d[k].get || d[k].set || k === '__proto__')) throw new TypeError('ledger_property_invalid');
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(d[k].value)).join(',') + '}';
}
function sha256(v) { return crypto.createHash('sha256').update(Buffer.isBuffer(v) ? v : Buffer.from(canonical(v))).digest('hex'); }
function key(v, type) { const k = v && v.type === type ? v : type === 'private' ? crypto.createPrivateKey(v) : crypto.createPublicKey(v); if (k.asymmetricKeyType !== 'ed25519') throw new TypeError('ledger_ed25519_required'); return k; }
function keyId(v) { const k = key(v, v && v.type === 'private' ? 'private' : 'public'); const p = k.type === 'private' ? crypto.createPublicKey(k) : k; return sha256(p.export({type:'spki',format:'der'})); }
function invalid(reason) { return {ok:false,decision:'invalid',reason,exitCode:2}; }
function hold(reason, extra={}) { return {ok:false,decision:'hold',reason,exitCode:1,...extra}; }
function build({repository, events, timestamp}, privateKey) {
  if (typeof repository !== 'string' || !REPO.test(repository) || !Array.isArray(events)) throw new TypeError('ledger_input_invalid');
  const signer = key(privateKey, 'private'), signerKeyId = keyId(signer), seen = new Set();
  let previousHash = '0'.repeat(64);
  const entries = events.map((event, index) => {
    if (!event || !ID.test(event.permitId || '') || !ID.test(event.deploymentId || '') ||
      !Number.isSafeInteger(event.consumedAt) || event.consumedAt < 0 || seen.has(event.permitId)) throw new TypeError('ledger_event_invalid:' + index);
    seen.add(event.permitId);
    const unsigned = {sequence:index+1,previousHash,permitId:event.permitId,deploymentId:event.deploymentId,
      consumedAt:event.consumedAt,signerKeyId};
    const entryHash = sha256({version:VERSION,repository,...unsigned});
    const signature = crypto.sign(null,Buffer.from(VERSION+'\0'+repository+'\0'+entryHash),signer).toString('base64');
    const entry = {...unsigned,entryHash,signature}; previousHash = entryHash; return entry;
  });
  const createdAt = timestamp === undefined ? Date.now() : timestamp;
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw new TypeError('ledger_timestamp_invalid');
  const unsigned = {version:VERSION,repository,createdAt,entryCount:entries.length,headHash:previousHash,entries};
  return {...unsigned,ledgerHash:sha256(unsigned)};
}
function verify(ledger, {publicKey, expectedRepository, now}={}) {
  try {
    if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger) || ledger.version !== VERSION ||
      typeof ledger.repository !== 'string' || !REPO.test(ledger.repository) ||
      !Number.isSafeInteger(ledger.createdAt) || !Number.isSafeInteger(ledger.entryCount) ||
      !Array.isArray(ledger.entries) || ledger.entryCount !== ledger.entries.length ||
      !HASH.test(ledger.headHash || '') || !HASH.test(ledger.ledgerHash || '')) return invalid('ledger_schema_invalid');
    const {ledgerHash,...unsignedLedger}=ledger;
    if (sha256(unsignedLedger) !== ledgerHash) return invalid('ledger_hash_invalid');
    if (expectedRepository !== ledger.repository) return hold('ledger_repository_mismatch');
    if (!publicKey) return invalid('ledger_public_key_missing');
    const pub=key(publicKey,'public'), expectedSigner=keyId(pub), seen=new Set();
    let previousHash='0'.repeat(64);
    for(let i=0;i<ledger.entries.length;i++){
      const e=ledger.entries[i];
      if(!e || Object.keys(e).sort().join('|')!==['consumedAt','deploymentId','entryHash','permitId','previousHash','sequence','signature','signerKeyId'].sort().join('|') ||
        e.sequence!==i+1 || e.previousHash!==previousHash || !ID.test(e.permitId||'') || !ID.test(e.deploymentId||'') ||
        !Number.isSafeInteger(e.consumedAt) || e.consumedAt<0 || e.signerKeyId!==expectedSigner ||
        !HASH.test(e.entryHash||'') || typeof e.signature!=='string' || seen.has(e.permitId)) return invalid('ledger_entry_invalid:'+i);
      const {entryHash,signature,...entry}=e, computed=sha256({version:VERSION,repository:ledger.repository,...entry});
      const sig=Buffer.from(signature,'base64');
      if(computed!==entryHash || sig.length!==64 || sig.toString('base64')!==signature ||
        !crypto.verify(null,Buffer.from(VERSION+'\0'+ledger.repository+'\0'+entryHash),pub,sig)) return invalid('ledger_entry_signature_invalid:'+i);
      if(Number.isSafeInteger(now) && e.consumedAt>now) return hold('ledger_future_consumption:'+i);
      seen.add(e.permitId); previousHash=entryHash;
    }
    if(previousHash!==ledger.headHash) return invalid('ledger_head_hash_invalid');
    return {ok:true,decision:'accept',reason:'deployment_consumption_ledger_verified',exitCode:0,
      repository:ledger.repository,entryCount:ledger.entryCount,headHash:ledger.headHash,consumedPermitIds:[...seen]};
  } catch(e) { return invalid(e.code || e.message || 'ledger_verification_failed'); }
}
module.exports={VERSION,canonical,sha256,keyId,build,verify};
