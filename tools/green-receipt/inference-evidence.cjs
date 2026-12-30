'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {URL}=require('node:url');
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function sha256(v){return crypto.createHash('sha256').update(v).digest('hex');}
function isLoopback(value){try{const u=new URL(value),h=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&(h==='localhost'||h==='::1'||/^127(?:\.\d{1,3}){3}$/.test(h));}catch{return false;}}
function blocked(reason,commit,tree,liveReceipt=null,errors=[]){return{schema:'heavenzfire.inference-throughput-evidence.v1',status:'BLOCKED',reason,errors,metric:0,sourceCommitSha:commit,sourceTreeSha:tree,liveReceipt,liveReceiptSha256:liveReceipt?sha256(Buffer.from(canonical(liveReceipt))):null,modelPulls:0,externalNetworkCalls:0,spendUsd:0};}
function verifyLiveInferenceReceipt(receipt,expectedCommit,expectedTree){
  const fail=reason=>({valid:false,reason});
  if(!receipt||typeof receipt!=='object'||receipt.schema!=='heavenzfire.live-inference-throughput.v1')return fail('live_receipt_shape_invalid');
  const signing=receipt.signing;
  if(!signing||signing.algorithm!=='Ed25519'||signing.verified!==true||typeof signing.publicKey!=='string'||typeof signing.signature!=='string')return fail('live_receipt_signature_shape_invalid');
  const {signing:ignored,...signedPayload}=receipt;
  const receiptSha256=signedPayload.receiptSha256;
  const {receiptSha256:ignoredHash,...unsigned}=signedPayload;
  if(typeof receiptSha256!=='string'||sha256(Buffer.from(canonical(unsigned)))!==receiptSha256)return fail('live_receipt_digest_invalid');
  try{const key=crypto.createPublicKey(signing.publicKey),sig=Buffer.from(signing.signature,'base64');if(sig.length!==64||!crypto.verify(null,Buffer.from(canonical(signedPayload)),key,sig))return fail('live_receipt_signature_invalid');}catch{return fail('live_receipt_signature_invalid');}
  if(receipt.sourceCommitSha!==expectedCommit||receipt.sourceTreeSha!==expectedTree)return fail('live_receipt_commit_binding_mismatch');
  if(!/^[a-f0-9]{40}$/.test(receipt.sourceCommitSha||'')||!/^[a-f0-9]{40}$/.test(receipt.sourceTreeSha||''))return fail('live_receipt_source_identity_invalid');
  if(receipt.engine!=='ollama'||!isLoopback(receipt.runtimeEndpoint))return fail('live_receipt_runtime_not_loopback_ollama');
  if(receipt.modelPulls!==0||receipt.externalNetworkCalls!==0||receipt.spendUsd!==0||receipt.suppliedResultCount!==0)return fail('live_receipt_policy_violation');
  if(typeof receipt.policy!=='string'||!receipt.policy.includes('already-running loopback runtime')||!receipt.policy.includes('no model pulls')||!receipt.policy.includes('no remote provider calls'))return fail('live_receipt_policy_missing');
  if(receipt.status==='PASS'){
    const expected=Number(receipt.tokenCount/(receipt.latencyMs/1000));
    if(receipt.liveInferenceCount!==1||receipt.source!=='local-engine'||typeof receipt.modelId!=='string'||!receipt.modelId.trim()||!Number.isFinite(receipt.latencyMs)||receipt.latencyMs<=0||!Number.isSafeInteger(receipt.tokenCount)||receipt.tokenCount<=0||!Number.isFinite(receipt.tokensPerSecond)||receipt.tokensPerSecond<=0||Math.abs(expected-receipt.tokensPerSecond)>1e-9||! /^[a-f0-9]{64}$/.test(receipt.inputSha256||'')||! /^[a-f0-9]{64}$/.test(receipt.outputSha256||''))return fail('live_receipt_metrics_invalid');
    return{valid:true,status:'PASS',metric:receipt.tokensPerSecond,reason:null};
  }
  if(receipt.status==='GAP'&&receipt.liveInferenceCount===0&&receipt.source==='none'&&receipt.modelId===null&&receipt.latencyMs===null&&receipt.tokenCount===0&&receipt.tokensPerSecond===null&&receipt.inputSha256===null&&receipt.outputSha256===null&&typeof receipt.reason==='string'&&receipt.reason.length>0)return{valid:true,status:'GAP',metric:0,reason:receipt.reason};
  return fail('live_receipt_status_or_metrics_invalid');
}
function evaluateLiveInferenceReceipt(receipt,expectedCommit,expectedTree){
  const checked=verifyLiveInferenceReceipt(receipt,expectedCommit,expectedTree);
  if(!checked.valid)return blocked('LIVE_INFERENCE_RECEIPT_INVALID',expectedCommit,expectedTree,null,[checked.reason]);
  if(checked.status==='GAP')return blocked('LIVE_INFERENCE_PROBE_GAP',expectedCommit,expectedTree,receipt,[checked.reason]);
  return{schema:'heavenzfire.inference-throughput-evidence.v1',status:'PASS',reason:null,errors:[],metric:checked.metric,sourceCommitSha:expectedCommit,sourceTreeSha:expectedTree,liveReceipt:receipt,liveReceiptSha256:sha256(Buffer.from(canonical(receipt))),modelPulls:0,externalNetworkCalls:0,spendUsd:0};
}
function inspectLiveInferenceReceipt(filePath,expectedCommit,expectedTree){
  if(!filePath)return blocked('LIVE_INFERENCE_RECEIPT_NOT_PROVIDED',expectedCommit,expectedTree);
  let receipt;try{receipt=JSON.parse(fs.readFileSync(filePath,'utf8'));}catch{return blocked('LIVE_INFERENCE_RECEIPT_UNREADABLE',expectedCommit,expectedTree);}
  return evaluateLiveInferenceReceipt(receipt,expectedCommit,expectedTree);
}
function verifyInferenceEvidence(e,expectedCommit,expectedTree){
  if(!e||typeof e!=='object'||e.schema!=='heavenzfire.inference-throughput-evidence.v1')return{valid:false,reason:'evidence_shape_invalid'};
  if(e.sourceCommitSha!==expectedCommit||e.sourceTreeSha!==expectedTree||e.modelPulls!==0||e.externalNetworkCalls!==0||e.spendUsd!==0)return{valid:false,reason:'evidence_commit_or_policy_mismatch'};
  if(e.liveReceipt===null){const valid=e.status==='BLOCKED'&&e.metric===0&&e.liveReceiptSha256===null&&['LIVE_INFERENCE_RECEIPT_NOT_PROVIDED','LIVE_INFERENCE_RECEIPT_UNREADABLE'].includes(e.reason);return{valid,reason:valid?null:'blocked_evidence_inconsistent'};}
  if(e.liveReceiptSha256!==sha256(Buffer.from(canonical(e.liveReceipt))))return{valid:false,reason:'live_receipt_evidence_digest_mismatch'};
  const checked=verifyLiveInferenceReceipt(e.liveReceipt,expectedCommit,expectedTree);
  if(!checked.valid)return{valid:false,reason:checked.reason};
  if(e.status==='BLOCKED')return{valid:checked.status==='GAP'&&e.reason==='LIVE_INFERENCE_PROBE_GAP'&&e.metric===0,reason:'blocked_evidence_inconsistent'};
  if(e.status==='PASS')return{valid:checked.status==='PASS'&&e.metric===checked.metric&&e.reason===null,reason:'pass_evidence_inconsistent'};
  return{valid:false,reason:'evidence_status_invalid'};
}
module.exports={canonical,sha256,isLoopback,verifyLiveInferenceReceipt,evaluateLiveInferenceReceipt,inspectLiveInferenceReceipt,verifyInferenceEvidence};
