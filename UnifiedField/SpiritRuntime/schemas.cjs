'use strict';
const HASH=/^[a-f0-9]{64}$/;
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STATES=['PENDING','LEASED','RUNNING','COMMITTED','FAILED'];
const TIERS=['read','prepare','commit-with-approval','forbidden'];
function need(ok,msg){if(!ok)throw new TypeError(msg);}
function text(v,n){need(typeof v==='string'&&v.trim().length>0,n+' must be non-empty');}
function hash(v,n){need(typeof v==='string'&&HASH.test(v),n+' must be SHA-256 hex');}
function id(v,n){need(typeof v==='string'&&ID.test(v),n+' is invalid');}
function utc(v,n){need(typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v)),n+' must be UTC ISO-8601');}
function object(v,n){need(v&&typeof v==='object'&&!Array.isArray(v),n+' must be object');}
function validateDot(v){
 object(v,'Dot'); id(v.id,'Dot.id'); text(v.serviceId,'Dot.serviceId'); hash(v.payloadHash,'Dot.payloadHash');
 need(STATES.includes(v.state),'Dot.state invalid'); utc(v.leaseExpiresUtc,'Dot.leaseExpiresUtc');
 need(Number.isSafeInteger(v.attemptCount)&&v.attemptCount>=0,'Dot.attemptCount invalid');
 need(v.receiptHash===null||HASH.test(v.receiptHash),'Dot.receiptHash invalid');
 if(['COMMITTED','FAILED'].includes(v.state))hash(v.receiptHash,'terminal Dot.receiptHash');
 if(['LEASED','RUNNING'].includes(v.state))text(v.leaseOwner,'active Dot.leaseOwner');
 return true;
}
function validatePermanentInstance(v){
 object(v,'PermanentInstance'); id(v.id,'PermanentInstance.id'); text(v.serviceId,'PermanentInstance.serviceId');
 text(v.name,'PermanentInstance.name'); hash(v.identityHash,'PermanentInstance.identityHash');
 object(v.stateSnapshot,'PermanentInstance.stateSnapshot'); utc(v.heartbeatUtc,'PermanentInstance.heartbeatUtc');
 need(Number.isSafeInteger(v.revision)&&v.revision>=0,'PermanentInstance.revision invalid'); return true;
}
function validateConsensusVote(v){
 object(v,'ConsensusVote'); hash(v.proposalHash,'vote.proposalHash'); text(v.voterId,'vote.voterId');
 need(Number.isFinite(v.weight)&&v.weight>0,'vote.weight must be positive');
 need(v.verdict==='AGREE'||v.verdict==='REJECT'||v.verdict==='ABSTAIN','vote.verdict invalid');
 utc(v.createdUtc,'vote.createdUtc'); hash(v.voteHash,'vote.voteHash'); return true;
}
function validateConsensusDecision(v){
 object(v,'ConsensusDecision'); hash(v.proposalHash,'decision.proposalHash');
 need(v.voteCount>=3&&Number.isSafeInteger(v.voteCount),'decision requires at least 3 votes');
 need(Number.isFinite(v.totalWeight)&&v.totalWeight>0,'decision.totalWeight invalid');
 need(Number.isFinite(v.approvalWeight)&&v.approvalWeight>=0,'decision.approvalWeight invalid');
 need(v.approvalWeight/v.totalWeight>=0.67,'decision requires >=0.67 vote weight');
 need(v.outcome==='ACCEPT'||v.outcome==='REJECT','decision.outcome invalid');
 hash(v.decisionHash,'decision.decisionHash'); return true;
}
function validateInferenceReceipt(v){
 object(v,'InferenceReceipt'); text(v.model,'receipt.model'); text(v.purpose,'receipt.purpose');
 for(const k of ['tokens','costEquivalent'])need(v[k]==='unknown'||(Number.isFinite(v[k])&&v[k]>=0),'receipt.'+k+' invalid');
 text(v.outcome,'receipt.outcome'); utc(v.timestampUtc,'receipt.timestampUtc');
 need(v.linkedTask===null||typeof v.linkedTask==='string','receipt.linkedTask invalid');
 hash(v.receiptHash,'receipt.receiptHash'); return true;
}
function validateGreenReceipt(v){
 object(v,'GreenReceipt'); text(v.branch,'green.branch'); hash(v.commitSha,'green.commitSha');
 need(v.ciRunId===null|| (typeof v.ciRunId==='string'&&v.ciRunId.length>0),'green.ciRunId invalid');
 need(v.ciRunUrl===null||(typeof v.ciRunUrl==='string'&&/^https:\/\//.test(v.ciRunUrl)),'green.ciRunUrl invalid');
 need(['success','failure','cancelled','queued','in_progress','unknown'].includes(v.conclusion),'green.conclusion invalid');
 need(Number.isSafeInteger(v.testsPassed)&&v.testsPassed>=0&&Number.isSafeInteger(v.testsFailed)&&v.testsFailed>=0,'green test counts invalid');
 return true;
}
function validateSpiritCapability(v){
 object(v,'SpiritCapability'); id(v.id,'capability.id'); text(v.description,'capability.description');
 need(TIERS.includes(v.permissionTier),'capability.permissionTier invalid');
 need(Array.isArray(v.actions)&&v.actions.length>0&&v.actions.every(x=>typeof x==='string'&&x.length>0),'capability.actions invalid'); return true;
}
function validateSpecialistContract(v){
 object(v,'SpecialistContract'); id(v.id,'contract.id'); text(v.specialist,'contract.specialist');
 need(['login','checkout','bot-challenge','research','file-operation'].includes(v.kind),'contract.kind invalid');
 need(Array.isArray(v.inputs)&&Array.isArray(v.outputs),'contract inputs/outputs invalid');
 need(TIERS.includes(v.permissionTier),'contract.permissionTier invalid'); return true;
}
function validateIntegration(v){
 object(v,'Integration'); id(v.id,'integration.id'); text(v.provider,'integration.provider');
 text(v.adapter,'integration.adapter'); need(TIERS.includes(v.permissionTier),'integration.permissionTier invalid');
 need(v.enabled===true||v.enabled===false,'integration.enabled invalid'); return true;
}
module.exports={STATES,TIERS,validateDot,validatePermanentInstance,validateConsensusVote,validateConsensusDecision,validateInferenceReceipt,validateGreenReceipt,validateSpiritCapability,validateSpecialistContract,validateIntegration};
