'use strict';
const crypto = require('node:crypto');
const VERSION = 'ExternalRootRotation v1';
const HASH = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const FIELDS = Object.freeze(['rotationId','sequence','previousRootHash','nextRootHash','commitSha','decision','timestamp']);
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
  const bytes=Buffer.isBuffer(value)?value:Buffer.from(canonical(value),'utf8');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function result(decision,reason,extra={}) {
  return {ok:decision==='accept',decision,reason,exitCode:decision==='accept'?0:decision==='hold'?1:2,...extra};
}
function validState(s) {
  return !!s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).sort().join(',')==='rootHash,sequence'&&Number.isSafeInteger(s.sequence)&&s.sequence>=0&&HASH.test(s.rootHash||'');
}
function validTimestamp(v) {
  return typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
}
function identity(x) {
  return {sequence:x.sequence,previousRootHash:x.previousRootHash,nextRootHash:x.nextRootHash,commitSha:x.commitSha,decision:x.decision,timestamp:x.timestamp};
}
function payload(record) {
  const {signature,...unsigned}=record;
  return Buffer.from(canonical({version:VERSION,...unsigned}),'utf8');
}
function sign(bytes,privateKey) {
  const key=privateKey&&privateKey.type==='private'?privateKey:crypto.createPrivateKey(privateKey);
  if(key.asymmetricKeyType!=='ed25519') throw new TypeError('private_key_must_be_ed25519');
  return crypto.sign(null,bytes,key).toString('base64');
}
function build(input,privateKey) {
  const timestamp=input&&input.timestamp||new Date().toISOString();
  if(!input||typeof input!=='object'||Array.isArray(input)||!validState(input.previousState)||
    !HASH.test(input.nextRootHash||'')||input.nextRootHash===input.previousState.rootHash||
    !COMMIT.test(input.commitSha||'')||!['accept','hold'].includes(input.decision||'accept')||!validTimestamp(timestamp))
    throw new TypeError('root_rotation_metadata_invalid');
  const data=identity({sequence:input.previousState.sequence+1,previousRootHash:input.previousState.rootHash,
    nextRootHash:input.nextRootHash,commitSha:input.commitSha,decision:input.decision||'accept',timestamp});
  if(!Number.isSafeInteger(data.sequence)) throw new TypeError('root_rotation_sequence_invalid');
  const record={rotationId:sha256(data),...data};
  return {...record,signature:sign(payload(record),privateKey)};
}
function verifySignature(record,publicKey) {
  try {
    if(!record||typeof record.signature!=='string'||!publicKey) return false;
    const sig=Buffer.from(record.signature,'base64');
    if(sig.length!==64||sig.toString('base64')!==record.signature) return false;
    const key=publicKey&&publicKey.type==='public'?publicKey:crypto.createPublicKey(publicKey);
    return key.asymmetricKeyType==='ed25519'&&crypto.verify(null,payload(record),key,sig);
  } catch { return false; }
}
function verify(record,trustedState,publicKey) {
  if(!record||typeof record!=='object'||Array.isArray(record)||
    Object.keys(record).sort().join(',')!==[...FIELDS,'signature'].sort().join(',')||
    !HASH.test(record.rotationId||'')||!Number.isSafeInteger(record.sequence)||record.sequence<1||
    !HASH.test(record.previousRootHash||'')||!HASH.test(record.nextRootHash||'')||
    record.previousRootHash===record.nextRootHash||!COMMIT.test(record.commitSha||'')||
    !['accept','hold'].includes(record.decision)||!validTimestamp(record.timestamp)||typeof record.signature!=='string')
    return result('invalid','root_rotation_schema_invalid');
  const {rotationId,...data}=record;
  if(rotationId!==sha256(data)) return result('invalid','root_rotation_id_mismatch');
  if(!verifySignature(record,publicKey)) return result('invalid','root_rotation_signature_invalid');
  if(!validState(trustedState)) return result('invalid','trusted_root_state_missing_or_invalid');
  if(record.sequence!==trustedState.sequence+1) return result('invalid','root_rotation_sequence_mismatch',{expectedSequence:trustedState.sequence+1,actualSequence:record.sequence});
  if(record.previousRootHash!==trustedState.rootHash) return result('invalid','trusted_root_hash_mismatch');
  if(record.decision==='hold') return result('hold','root_rotation_explicit_hold',{rotationId,sequence:record.sequence,currentRootHash:trustedState.rootHash});
  return result('accept','root_rotation_verified',{rotationId,nextState:{sequence:record.sequence,rootHash:record.nextRootHash}});
}
module.exports={VERSION,FIELDS,canonical,sha256,build,verifySignature,verify,validState};
