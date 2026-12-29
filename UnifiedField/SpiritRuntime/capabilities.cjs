'use strict';
const {sha256}=require('../NativeCore/canonical.cjs');
const {validateSpiritCapability,validateSpecialistContract,validateIntegration,TIERS}=require('./schemas.cjs');
const TIER_RANK={read:0,prepare:1,'commit-with-approval':2,forbidden:99};
class SpiritRegistry{
 constructor(){this.capabilities=new Map();this.contracts=new Map();this.integrations=new Map();}
 registerCapability(c){validateSpiritCapability(c);if(this.capabilities.has(c.id))throw new Error('CAPABILITY_EXISTS');this.capabilities.set(c.id,Object.freeze({...c,actions:Object.freeze([...c.actions])}));return this.capabilities.get(c.id);}
 registerContract(c){validateSpecialistContract(c);if(this.contracts.has(c.id))throw new Error('CONTRACT_EXISTS');this.contracts.set(c.id,Object.freeze({...c,inputs:Object.freeze([...c.inputs]),outputs:Object.freeze([...c.outputs])}));return this.contracts.get(c.id);}
 registerIntegration(i){validateIntegration(i);if(this.integrations.has(i.id))throw new Error('INTEGRATION_EXISTS');this.integrations.set(i.id,Object.freeze({...i}));return this.integrations.get(i.id);}
 authorize({capabilityId,action,requestedTier,approval=null}){const c=this.capabilities.get(capabilityId);if(!c)return {allowed:false,reason:'UNKNOWN_CAPABILITY'};if(!c.actions.includes(action))return {allowed:false,reason:'ACTION_NOT_REGISTERED'};if(!TIERS.includes(requestedTier)||requestedTier==='forbidden'||c.permissionTier==='forbidden')return {allowed:false,reason:'FORBIDDEN'};if(TIER_RANK[requestedTier]>TIER_RANK[c.permissionTier])return {allowed:false,reason:'TIER_EXCEEDS_CAPABILITY'};if(requestedTier==='commit-with-approval'){if(!approval||approval.action!==action||approval.capabilityId!==capabilityId||approval.approved!==true||!approval.approverId||!approval.expiresUtc||Date.parse(approval.expiresUtc)<=Date.now())return {allowed:false,reason:'APPROVAL_REQUIRED'};const body={capabilityId:approval.capabilityId,action:approval.action,approverId:approval.approverId,expiresUtc:approval.expiresUtc,approved:true};if(sha256(body)!==approval.approvalHash)return {allowed:false,reason:'INVALID_APPROVAL'};}return {allowed:true,reason:'AUTHORIZED'};}
}
function approvalReceipt({capabilityId,action,approverId,expiresUtc}){const body={capabilityId,action,approverId,expiresUtc,approved:true};return Object.freeze({...body,approvalHash:sha256(body)});}
module.exports={SpiritRegistry,approvalReceipt};
