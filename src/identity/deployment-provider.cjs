'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
function abstain(r,reason){return{decision:0,taskId:r&&r.taskId,approvalId:r&&r.approvalId,label:'abstain',reasons:[reason]};}
function createIdentityDispatchGate(identityProvider,authorizeAdmission){
 if(!identityProvider||typeof identityProvider.authorizeDispatch!=='function'||typeof authorizeAdmission!=='function')throw new TypeError('identity_and_admission_providers_required');
 return async function(request){
  try{
   const identity=await identityProvider.authorizeDispatch(request);
   if(!identity||identity.decision!==1||identity.taskId!==request.taskId||identity.approvalId!==request.approvalId||typeof identity.identityId!=='string'||typeof identity.keyId!=='string')return abstain(request,'identity_authorization_not_verified');
   const admission=await authorizeAdmission(request);
   if(!admission||admission.decision!==1||admission.taskId!==request.taskId||admission.approvalId!==request.approvalId)return abstain(request,'autonomy_admission_not_allowed');
   return{...admission,taskId:request.taskId,approvalId:request.approvalId,identityId:identity.identityId,keyId:identity.keyId,attestationNonceSha256:identity.attestationNonceSha256,trustGeneration:identity.trustGeneration===undefined?identityProvider.trustGeneration:identity.trustGeneration};
  }catch{return abstain(request,'identity_dispatch_gate_error');}
 };
}
async function loadPinnedIdentityProvider({modulePath,moduleSha256,workspace}={}){
 if(typeof modulePath!=='string'||!path.isAbsolute(modulePath)||typeof workspace!=='string'||!path.isAbsolute(workspace)||typeof moduleSha256!=='string'||!/^[a-f0-9]{64}$/.test(moduleSha256))throw new TypeError('identity_provider_pin_configuration_invalid');
 const root=await fs.realpath(workspace),target=path.resolve(modulePath),rel=path.relative(root,target);
 if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))throw new Error('identity_provider_path_outside_workspace');
 const stat=await fs.lstat(target);if(!stat.isFile()||stat.isSymbolicLink())throw new Error('identity_provider_must_be_regular_file');
 const resolved=await fs.realpath(target),realRel=path.relative(root,resolved);
 if(!realRel||realRel==='..'||realRel.startsWith('..'+path.sep)||path.isAbsolute(realRel))throw new Error('identity_provider_realpath_outside_workspace');
 const bytes=await fs.readFile(resolved),actual=crypto.createHash('sha256').update(bytes).digest();
 if(!crypto.timingSafeEqual(actual,Buffer.from(moduleSha256,'hex')))throw new Error('identity_provider_digest_mismatch');
 const loaded=require(resolved);if(!loaded||typeof loaded.createIdentityAuthorizationProvider!=='function')throw new TypeError('identity_provider_factory_missing');
 const p=await loaded.createIdentityAuthorizationProvider();
 if(!p||typeof p.authorizeDispatch!=='function'||typeof p.close!=='function'||!Number.isSafeInteger(p.trustGeneration)||p.trustGeneration<1||typeof p.checkpointRevision!=='string'||!p.checkpointRevision.trim())throw new TypeError('identity_provider_contract_invalid');
 return Object.freeze(p);
}
module.exports={createIdentityDispatchGate,loadPinnedIdentityProvider};
