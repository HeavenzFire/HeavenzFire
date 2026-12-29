'use strict';
const crypto=require('node:crypto');
const VERSION='EmergencyRootControl v1';
const HASH=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const FIELDS=Object.freeze(['eventId','sequence','previousControlHash','action','targetKeyId','commitSha','reason','timestamp','signerKeyId']);
const ZERO='0'.repeat(64);
function canonical(v){
 if(v===null||typeof v!=='object'){const s=JSON.stringify(v);if(s===undefined||(typeof v==='number'&&!Number.isFinite(v)))throw new TypeError('non_canonical_value');return s;}
 if(Array.isArray(v)){const a=[];for(let i=0;i<v.length;i++){if(!Object.prototype.hasOwnProperty.call(v,i))throw new TypeError('non_canonical_value');a.push(canonical(v[i]));}return '['+a.join(',')+']';}
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}
function sha256(v){return crypto.createHash('sha256').update(Buffer.isBuffer(v)?v:Buffer.from(canonical(v),'utf8')).digest('hex');}
function validTimestamp(v){return typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
function keyObject(value,type){const k=value&&value.type===type?value:type==='private'?crypto.createPrivateKey(value):crypto.createPublicKey(value);if(k.asymmetricKeyType!=='ed25519')throw new TypeError('ed25519_key_required');return k;}
function keyId(key){const k=keyObject(key,key&&key.type==='private'?'private':'public');const pub=k.type==='private'?crypto.createPublicKey(k):k;return sha256(pub.export({type:'spki',format:'der'}));}
function validState(s){
 return !!s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).sort().join(',')==='controlHash,frozen,revokedKeyIds,sequence'&&HASH.test(s.controlHash||'')&&Number.isSafeInteger(s.sequence)&&s.sequence>=0&&typeof s.frozen==='boolean'&&Array.isArray(s.revokedKeyIds)&&s.revokedKeyIds.every(x=>HASH.test(x))&&s.revokedKeyIds.join(',')===[...new Set(s.revokedKeyIds)].sort().join(',');
}
function initialState(){return {controlHash:ZERO,sequence:0,frozen:false,revokedKeyIds:[]};}
function unsigned(record){const out={};for(const f of FIELDS)out[f]=record[f];return out;}
function signedBytes(record){return Buffer.from(canonical({version:VERSION,...unsigned(record)}),'utf8');}
function build(input,privateKey){
 const state=input&&input.trustedState,action=input&&input.action,target=input&&input.targetKeyId||null;
 const timestamp=input&&input.timestamp||new Date().toISOString();
 if(!validState(state)||state.frozen||!['freeze','revoke'].includes(action)||!COMMIT.test(input.commitSha||'')||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>512||!validTimestamp(timestamp))throw new TypeError('control_metadata_invalid');
 if(action==='freeze'&&target!==null)throw new TypeError('freeze_target_forbidden');
 if(action==='revoke'&&(!HASH.test(target||'')||target===keyId(privateKey)||state.revokedKeyIds.includes(target)))throw new TypeError('revocation_target_invalid');
 const data={sequence:state.sequence+1,previousControlHash:state.controlHash,action,targetKeyId:target,commitSha:input.commitSha,reason:input.reason,timestamp,signerKeyId:keyId(privateKey)};
 if(!Number.isSafeInteger(data.sequence))throw new TypeError('control_sequence_invalid');
 const record={eventId:sha256(data),...data};
 record.signature=crypto.sign(null,signedBytes(record),keyObject(privateKey,'private')).toString('base64');
 return record;
}
function verify(record,state,rootPublicKey){
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).sort().join(',')!==[...FIELDS,'signature'].sort().join(',')||!HASH.test(record.eventId||'')||!Number.isSafeInteger(record.sequence)||record.sequence<1||!HASH.test(record.previousControlHash||'')||!['freeze','revoke'].includes(record.action)||!COMMIT.test(record.commitSha||'')||typeof record.reason!=='string'||!record.reason.trim()||record.reason.length>512||!validTimestamp(record.timestamp)||typeof record.signature!=='string'||(record.action==='freeze'?record.targetKeyId!==null:!HASH.test(record.targetKeyId||'')))return result('invalid','control_schema_invalid');
 const data=unsigned(record);delete data.eventId;if(record.eventId!==sha256(data))return result('invalid','control_event_id_mismatch');
 let key;try{key=keyObject(rootPublicKey,'public');}catch{return result('invalid','trusted_root_key_invalid');}
 if(keyId(key)!==record.signerKeyId)return result('invalid','control_signer_mismatch');
 let sig;try{sig=Buffer.from(record.signature,'base64');if(sig.length!==64||sig.toString('base64')!==record.signature||!crypto.verify(null,signedBytes(record),key,sig))return result('invalid','control_signature_invalid');}catch{return result('invalid','control_signature_invalid');}
 if(!validState(state))return result('invalid','control_state_missing_or_invalid');
 if(state.frozen)return result('hold','emergency_freeze_already_active');
 if(state.revokedKeyIds.includes(record.signerKeyId))return result('invalid','control_signer_revoked');
 if(record.sequence!==state.sequence+1)return result('invalid','control_sequence_mismatch');
 if(record.previousControlHash!==state.controlHash)return result('invalid','control_chain_mismatch');
 if(record.action==='revoke'&&(record.targetKeyId===record.signerKeyId||state.revokedKeyIds.includes(record.targetKeyId)))return result('invalid','revocation_target_invalid');
 const next={controlHash:sha256(record),sequence:record.sequence,frozen:record.action==='freeze',revokedKeyIds:record.action==='revoke'?[...state.revokedKeyIds,record.targetKeyId].sort():state.revokedKeyIds.slice()};
 return result(record.action==='freeze'?'hold':'accept',record.action==='freeze'?'emergency_freeze_activated':'signer_revoked',{nextState:next});
}
function result(decision,reason,extra={}){return {ok:decision==='accept',decision,reason,exitCode:decision==='accept'?0:decision==='hold'?1:2,...extra};}
module.exports={VERSION,FIELDS,ZERO,canonical,sha256,keyId,initialState,validState,build,verify};
