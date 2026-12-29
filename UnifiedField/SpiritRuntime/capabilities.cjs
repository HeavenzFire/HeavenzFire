'use strict';
const {validateSpiritCapability,validateSpecialistContract,validateIntegration,TIERS}=require('./schemas.cjs');
class SpiritRegistry{
 constructor(){this.capabilities=new Map();this.contracts=new Map();this.integrations=new Map();}
 registerCapability(c){validateSpiritCapability(c);if(this.capabilities.has(c.id))throw new Error('CAPABILITY_EXISTS');this.capabilities.set(c.id,Object.freeze({...c,actions:Object.freeze([...c.actions])}));return this.capabilities.get(c.id);}
 registerContract(c){validateSpecialistContract(c);if(this.contracts.has(c.id))throw new Error('CONTRACT_EXISTS');this.contracts.set(c.id,Object.freeze({...c,inputs:Object.freeze([...c.inputs]),outputs:Object.freeze([...c.outputs])}));return this.contracts.get(c.id);}
 registerIntegration(i){validateIntegration(i);if(this.integrations.has(i.id))throw new Error('INTEGRATION_EXISTS');this.integrations.set(i.id,Object.freeze({...i}));return this.integrations.get(i.id);}
 authorize({capabilityId,action,requestedTier,approval=null,identityRegistry=null,commitSha=null,now=Date.now()}){
  const c=this.capabilities.get(capabilityId);if(!c)return {allowed:false,reason:'UNKNOWN_CAPABILITY'};
  if(!c.actions.includes(action))return {allowed:false,reason:'ACTION_NOT_REGISTERED'};
  if(!TIERS.includes(requestedTier)||requestedTier==='forbidden'||c.permissionTier==='forbidden')return {allowed:false,reason:'FORBIDDEN'};
  if(requestedTier!==c.permissionTier)return {allowed:false,reason:'TIER_MISMATCH'};
  if(requestedTier==='commit-with-approval'){
   if(!identityRegistry||!commitSha)return {allowed:false,reason:'APPROVAL_IDENTITY_REQUIRED'};
   const result=identityRegistry.verifyApproval(approval,{capabilityId,action,commitSha,now});
   if(!result.valid)return {allowed:false,reason:result.reason};
  }
  return {allowed:true,reason:'AUTHORIZED'};
 }
}
module.exports={SpiritRegistry};
