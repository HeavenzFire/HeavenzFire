'use strict';
const crypto = require('node:crypto');
const VERSION='CutoverCertificate v1';
const FIELDS=Object.freeze(['certificateId','commitSha','probeHash','signoffHash','promotionHash','readinessScore','decision','timestamp']);
const SHA256=/^[a-f0-9]{64}$/, COMMIT=/^[a-f0-9]{40}$/, DECISIONS=new Set(['complete','hold']);
const MIN_READINESS_SCORE=0.90;
function canonical(v){
  if(v===null||typeof v!=='object'){const s=JSON.stringify(v);if(s===undefined||(typeof v==='number'&&!Number.isFinite(v)))throw new TypeError('non_canonical_value');return s;}
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}
function unsignedPayload(c){const {signature,...u}=c;return {version:VERSION,...u};}
function canonicalPayload(c){return Buffer.from(canonical(unsignedPayload(c)),'utf8');}
function sha256(v){return crypto.createHash('sha256').update(Buffer.isBuffer(v)?v:Buffer.from(canonical(v),'utf8')).digest('hex');}
function verifySignature(c,publicKey){try{if(typeof c.signature!=='string'||!publicKey)return false;const sig=Buffer.from(c.signature,'base64');if(sig.length!==64||sig.toString('base64')!==c.signature)return false;const key=publicKey.type==='public'?publicKey:crypto.createPublicKey(publicKey);return key.asymmetricKeyType==='ed25519'&&crypto.verify(null,canonicalPayload(c),key,sig);}catch{return false;}}
function signCertificate(c,privateKey){const key=privateKey&&privateKey.type==='private'?privateKey:crypto.createPrivateKey(privateKey);if(key.asymmetricKeyType!=='ed25519')throw new TypeError('private_key_must_be_ed25519');return {...c,signature:crypto.sign(null,canonicalPayload(c),key).toString('base64')};}
function result(decision,reason,extra={}){return {ok:decision==='complete',decision,reason,exitCode:decision==='complete'?0:decision==='hold'?1:2,...extra};}
function validTimestamp(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));}
function validSchema(c){if(!c||typeof c!=='object'||Array.isArray(c))return false;const keys=Object.keys(c).sort(),expected=[...FIELDS,'signature'].sort();return keys.length===expected.length&&keys.every((k,i)=>k===expected[i])&&typeof c.certificateId==='string'&&c.certificateId.trim().length>0&&COMMIT.test(c.commitSha||'')&&SHA256.test(c.probeHash||'')&&SHA256.test(c.signoffHash||'')&&SHA256.test(c.promotionHash||'')&&typeof c.readinessScore==='number'&&Number.isFinite(c.readinessScore)&&c.readinessScore>=0&&c.readinessScore<=1&&DECISIONS.has(c.decision)&&validTimestamp(c.timestamp)&&typeof c.signature==='string';}
function evaluate(c,options={}){if(!validSchema(c))return result('invalid','certificate_schema_invalid');if(!verifySignature(c,options.publicKey))return result('invalid','signature_invalid');if(c.readinessScore<MIN_READINESS_SCORE)return result('hold','readiness_score_below_threshold',{readinessScore:c.readinessScore,minimumReadinessScore:MIN_READINESS_SCORE});if(c.decision!=='complete')return result('hold','certificate_requests_hold');return result('complete','signed_cutover_completion_verified',{certificateId:c.certificateId,commitSha:c.commitSha,certificateHash:sha256(canonicalPayload(c)),readinessScore:c.readinessScore});}
module.exports={VERSION,FIELDS,MIN_READINESS_SCORE,canonical,canonicalPayload,sha256,signCertificate,verifySignature,evaluate};
