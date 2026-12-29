'use strict';
const crypto=require('node:crypto');
const controls=require('./emergency-root-control.js');
const links=require('./artifact-links.js');
const VERSION='RevocationAwareReleaseChain v1';
const HASH=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const FIELDS=Object.freeze(['verificationId','commitSha','artifactChainHash','controlLogHash','controlSequence','decision','timestamp','signerKeyIds','revokedKeyIds']);
function canonical(v){
 if(v===null||typeof v!=='object'){const s=JSON.stringify(v);if(s===undefined||(typeof v==='number'&&!Number.isFinite(v)))throw new TypeError('non_canonical_value');return s;}
 if(Array.isArray(v)){const a=[];for(let i=0;i<v.length;i++){if(!Object.prototype.hasOwnProperty.call(v,i))throw new TypeError('non_canonical_value');a.push(canonical(v[i]));}return '['+a.join(',')+']';}
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}
function sha256(v){return crypto.createHash('sha256').update(Buffer.isBuffer(v)?v:Buffer.from(canonical(v),'utf8')).digest('hex');}
function keyObject(v,type){const k=v&&v.type===type?v:type==='private'?crypto.createPrivateKey(v):crypto.createPublicKey(v);if(k.asymmetricKeyType!=='ed25519')throw new TypeError('ed25519_key_required');return k;}
function keyId(v){const k=keyObject(v,v&&v.type==='private'?'private':'public');const p=k.type==='private'?crypto.createPublicKey(k):k;return sha256(p.export({type:'spki',format:'der'}));}
function payload(record){const {signature,...u}=record;return Buffer.from(canonical({version:VERSION,...u}),'utf8');}
function outcome(decision,reason,extra={}){return {ok:decision==='release',decision,reason,exitCode:decision==='release'?0:decision==='hold'?1:2,...extra};}
function assess(packet,controlLog,rootPublicKey,publicKeys){
 if(!Array.isArray(controlLog)||!publicKeys||typeof publicKeys!=='object'||Array.isArray(publicKeys))return outcome('invalid','revocation_inputs_invalid');
 let state=controls.initialState();
 for(let i=0;i<controlLog.length;i++){
  const r=controls.verify(controlLog[i],state,rootPublicKey);
  if(r.exitCode===2)return outcome('invalid','root_control_chain_invalid',{index:i,control:r});
  if(r.exitCode===1){const frozen=r.nextState||state;return outcome('hold','emergency_root_freeze_active',{index:i,state:frozen,controlSequence:frozen.sequence,controlHash:frozen.controlHash,revokedKeyIds:frozen.revokedKeyIds});}
  state=r.nextState;
 }
 const names=links.NAMES;
 if(Object.keys(publicKeys).length!==names.length||!names.every(n=>Object.prototype.hasOwnProperty.call(publicKeys,n)))return outcome('invalid','artifact_public_keys_incomplete');
 const signerKeyIds={};
 for(const n of names){try{signerKeyIds[n]=keyId(publicKeys[n]);}catch{return outcome('invalid','artifact_public_key_invalid',{artifact:n});}}
 const revoked=state.revokedKeyIds;
 for(const n of names)if(revoked.includes(signerKeyIds[n]))return outcome('invalid','artifact_signer_revoked',{artifact:n,signerKeyId:signerKeyIds[n],controlSequence:state.sequence});
 const chain=links.verify(packet,{publicKeys});
 if(chain.exitCode===2)return outcome('invalid','release_artifact_chain_invalid',{chain});
 if(chain.exitCode===1)return outcome('hold','release_artifact_chain_hold',{chain,controlSequence:state.sequence});
 if(!packet||!COMMIT.test(packet.commitSha||''))return outcome('invalid','release_packet_commit_invalid');
 return outcome('release','revocation_aware_release_chain_verified',{controlSequence:state.sequence,controlHash:state.controlHash,signerKeyIds,revokedKeyIds:revoked,chain});
}
function build(input,privateKey){
 if(!input||typeof input!=='object'||!input.packet||!Array.isArray(input.controlLog)||!input.rootPublicKey||!input.publicKeys)throw new TypeError('revocation_chain_inputs_missing');
 const a=assess(input.packet,input.controlLog,input.rootPublicKey,input.publicKeys);
 if(a.exitCode===2)throw new TypeError('revocation_chain_not_verified:'+a.reason);
 const timestamp=input.timestamp||new Date().toISOString();
 if(typeof timestamp!=='string'||!Number.isFinite(Date.parse(timestamp))||new Date(timestamp).toISOString()!==timestamp)throw new TypeError('revocation_chain_timestamp_invalid');
 const data={commitSha:input.packet.commitSha,artifactChainHash:sha256(input.packet),controlLogHash:sha256(input.controlLog),controlSequence:a.controlSequence===undefined?input.controlLog.length:a.controlSequence,decision:a.decision,timestamp,signerKeyIds:a.signerKeyIds||{},revokedKeyIds:a.revokedKeyIds||[]};
 const record={verificationId:sha256(data),...data};
 return {...record,signature:crypto.sign(null,payload(record),keyObject(privateKey,'private')).toString('base64')};
}
function verify(record,input){
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).sort().join(',')!==[...FIELDS,'signature'].sort().join(',')||!HASH.test(record.verificationId||'')||!COMMIT.test(record.commitSha||'')||!HASH.test(record.artifactChainHash||'')||!HASH.test(record.controlLogHash||'')||!Number.isSafeInteger(record.controlSequence)||record.controlSequence<0||!['release','hold'].includes(record.decision)||typeof record.timestamp!=='string'||!Number.isFinite(Date.parse(record.timestamp))||new Date(record.timestamp).toISOString()!==record.timestamp||!record.signerKeyIds||typeof record.signerKeyIds!=='object'||Array.isArray(record.signerKeyIds)||!Array.isArray(record.revokedKeyIds)||typeof record.signature!=='string')return outcome('invalid','revocation_chain_schema_invalid');
 const {verificationId,signature,...data}=record;if(verificationId!==sha256(data))return outcome('invalid','revocation_chain_id_mismatch');
 try{const sig=Buffer.from(record.signature,'base64');if(sig.length!==64||sig.toString('base64')!==record.signature||!crypto.verify(null,payload(record),keyObject(input.rootPublicKey,'public'),sig))return outcome('invalid','revocation_chain_signature_invalid');}catch{return outcome('invalid','revocation_chain_signature_invalid');}
 if(!input||!input.packet||!Array.isArray(input.controlLog)||!input.publicKeys)return outcome('invalid','revocation_chain_sources_missing');
 if(record.commitSha!==input.packet.commitSha||record.artifactChainHash!==sha256(input.packet)||record.controlLogHash!==sha256(input.controlLog))return outcome('invalid','revocation_chain_source_mismatch');
 const a=assess(input.packet,input.controlLog,input.rootPublicKey,input.publicKeys);
 if(a.exitCode===2)return outcome('invalid','revocation_chain_reassessment_invalid',{assessment:a});
 const expectedDecision=a.decision;
 if(a.reason==='emergency_root_freeze_active'){
  if(record.decision!=='hold'||record.controlSequence!==input.controlLog.length||canonical(record.revokedKeyIds)!==canonical(a.revokedKeyIds||[]))return outcome('invalid','revocation_chain_assessment_mismatch',{assessment:a});
  return outcome('hold','revocation_aware_release_hold',{verificationId,commitSha:record.commitSha,controlSequence:record.controlSequence,assessment:a});
 }
 if(record.decision!==expectedDecision||record.controlSequence!==(a.controlSequence===undefined?input.controlLog.length:a.controlSequence)||canonical(record.signerKeyIds)!==canonical(a.signerKeyIds||{})||canonical(record.revokedKeyIds)!==canonical(a.revokedKeyIds||[]))return outcome('invalid','revocation_chain_assessment_mismatch',{assessment:a});
 return outcome(expectedDecision,expectedDecision==='release'?'revocation_aware_release_chain_verified':'revocation_aware_release_hold',{verificationId,commitSha:record.commitSha,controlSequence:record.controlSequence,assessment:a});
}
module.exports={VERSION,FIELDS,canonical,sha256,keyId,assess,build,verify};
