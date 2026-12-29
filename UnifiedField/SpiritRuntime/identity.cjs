'use strict';
const crypto=require('node:crypto');
const {canonicalJson,sha256}=require('../NativeCore/canonical.cjs');

function generateIdentity(approverId){
 if(typeof approverId!=='string'||!approverId.trim())throw new TypeError('approverId required');
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 return Object.freeze({approverId,publicKeyPem:publicKey.export({type:'spki',format:'pem'}),privateKeyPem:privateKey.export({type:'pkcs8',format:'pem'})});
}
class IdentityRegistry{
 constructor(){this.identities=new Map();this.revoked=new Set();}
 register({approverId,publicKeyPem}){
  if(typeof approverId!=='string'||!approverId.trim()||typeof publicKeyPem!=='string')throw new TypeError('INVALID_IDENTITY');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')throw new TypeError('IDENTITY_KEY_MUST_BE_ED25519');
  if(this.identities.has(approverId))throw new Error('IDENTITY_EXISTS');
  this.identities.set(approverId,key);return true;
 }
 revoke(approverId){if(!this.identities.has(approverId))return false;this.revoked.add(approverId);return true;}
 isRevoked(approverId){return this.revoked.has(approverId);}
 verifyApproval(receipt,{capabilityId,action,commitSha,now=Date.now()}={}){
  if(!receipt||typeof receipt!=='object'||receipt.approved!==true)return {valid:false,reason:'UNSIGNED_OR_INVALID_APPROVAL'};
  const key=this.identities.get(receipt.approverId);
  if(!key)return {valid:false,reason:'UNKNOWN_APPROVER'};
  if(this.isRevoked(receipt.approverId))return {valid:false,reason:'APPROVER_REVOKED'};
  if(receipt.capabilityId!==capabilityId||receipt.action!==action||receipt.commitSha!==commitSha)return {valid:false,reason:'APPROVAL_SCOPE_MISMATCH'};
  if(!Number.isFinite(Date.parse(receipt.expiresUtc))||Date.parse(receipt.expiresUtc)<=now)return {valid:false,reason:'APPROVAL_EXPIRED'};
  const body={approverId:receipt.approverId,capabilityId:receipt.capabilityId,action:receipt.action,commitSha:receipt.commitSha,expiresUtc:receipt.expiresUtc,approved:true};
  if(sha256(body)!==receipt.approvalHash)return {valid:false,reason:'APPROVAL_HASH_MISMATCH'};
  let signature;try{signature=Buffer.from(receipt.signature,'base64');}catch{return {valid:false,reason:'APPROVAL_SIGNATURE_INVALID'};}
  const valid=crypto.verify(null,Buffer.from(canonicalJson(body)),key,signature);
  return valid?{valid:true,approverId:receipt.approverId}:{valid:false,reason:'APPROVAL_SIGNATURE_INVALID'};
 }
}
function signApprovalReceipt({identity,capabilityId,action,commitSha,expiresUtc}){
 if(!identity||typeof identity.privateKeyPem!=='string')throw new TypeError('PRIVATE_SIGNING_KEY_REQUIRED');
 if(typeof identity.approverId!=='string'||!identity.approverId.trim()||typeof capabilityId!=='string'||!capabilityId.trim()||typeof action!=='string'||!action.trim())throw new TypeError('APPROVAL_SCOPE_REQUIRED');
 if(typeof commitSha!=='string'||!(/^[a-f0-9]{40}$/.test(commitSha)||/^[a-f0-9]{64}$/.test(commitSha)))throw new TypeError('APPROVAL_COMMIT_SHA_INVALID');
 if(typeof expiresUtc!=='string'||!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?Z$/.test(expiresUtc)||!Number.isFinite(Date.parse(expiresUtc)))throw new TypeError('APPROVAL_EXPIRY_INVALID');
 const body={approverId:identity.approverId,capabilityId,action,commitSha,expiresUtc,approved:true};
 const privateKey=crypto.createPrivateKey(identity.privateKeyPem);
 if(privateKey.asymmetricKeyType!=='ed25519')throw new TypeError('SIGNING_KEY_MUST_BE_ED25519');
 const signature=crypto.sign(null,Buffer.from(canonicalJson(body)),privateKey).toString('base64');
 return Object.freeze({...body,approvalHash:sha256(body),signature});
}
module.exports={generateIdentity,IdentityRegistry,signApprovalReceipt};
