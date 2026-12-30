'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {URL}=require('node:url');
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function sha256(v){return crypto.createHash('sha256').update(v).digest('hex');}
function isLoopback(v){try{const u=new URL(v),h=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');return['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&(h==='localhost'||h==='::1'||/^127(?:\.\d{1,3}){3}$/.test(h));}catch{return false;}}
function runtimeAllowed(r){if(r.engine==='ollama')return isLoopback(r.runtimeEndpoint);if(r.engine==='llama.cpp')return r.runtimeEndpoint==='local-process://llama-cli';if(r.engine==='llama-server'){try{const u=new URL(r.runtimeEndpoint);return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/completion';}catch{return false;}}return false;}
function blocked(reason,commit,tree,receipt=null,errors=[]){return{schema:'heavenzfire.inference-throughput-evidence.v1',status:'BLOCKED',reason,errors,metric:0,sourceCommitSha:commit,sourceTreeSha:tree,liveReceipt:receipt,liveReceiptSha256:receipt?sha256(Buffer.from(canonical(receipt))):null,modelPulls:0,externalNetworkCalls:0,spendUsd:0};}
function verifyLiveInferenceReceipt(r,commit,tree){
 const fail=reason=>({valid:false,reason});
 if(!r||typeof r!=='object'||r.schema!=='heavenzfire.live-inference-throughput.v1')return fail('live_receipt_shape_invalid');
 const s=r.signing;if(!s||s.algorithm!=='Ed25519'||s.verified!==true||typeof s.publicKey!=='string'||typeof s.signature!=='string')return fail('live_receipt_signature_shape_invalid');
 const{signing,...u}=r;try{const key=crypto.createPublicKey(s.publicKey),sig=Buffer.from(s.signature,'base64');if(sig.length!==64||!crypto.verify(null,Buffer.from(canonical(u)),key,sig))return fail('live_receipt_signature_invalid');}catch{return fail('live_receipt_signature_invalid');}
 if(r.sourceCommitSha!==commit||r.sourceTreeSha!==tree||!/^[a-f0-9]{40}$/.test(r.sourceCommitSha||'')||!/^[a-f0-9]{40}$/.test(r.sourceTreeSha||''))return fail('live_receipt_commit_binding_mismatch');
 if(r.modelPulls!==0||r.externalNetworkCalls!==0||r.spendUsd!==0||r.suppliedResultCount!==0||r.requestedTokenCount!==100)return fail('live_receipt_policy_or_request_violation');
 if(typeof r.policy!=='string'||!r.policy.toLowerCase().includes('preinstalled local'))return fail('live_receipt_policy_missing');
 if(r.status==='PASS'){
  const expected=r.tokenCount/(r.latencyMs/1000);
  if(!runtimeAllowed(r)||r.liveInferenceCount!==1||r.source!=='local-engine'||typeof r.modelId!=='string'||!r.modelId.trim()||!Number.isFinite(r.latencyMs)||r.latencyMs<=0||!Number.isFinite(r.requestLatencyMs)||r.requestLatencyMs<=0||r.tokenCount!==100||!Number.isFinite(r.tokensPerSecond)||r.tokensPerSecond<=0||Math.abs(expected-r.tokensPerSecond)>1e-9||!/^[a-f0-9]{64}$/.test(r.inputSha256||'')||!/^[a-f0-9]{64}$/.test(r.outputSha256||''))return fail('live_receipt_metrics_invalid');
  return{valid:true,status:'PASS',metric:r.tokensPerSecond,reason:null};
 }
 if(r.status==='GAP'&&r.liveInferenceCount===0&&r.source==='none'&&r.engine===null&&r.runtimeEndpoint===null&&r.modelId===null&&r.latencyMs===null&&r.requestLatencyMs===null&&r.tokenCount===0&&r.tokensPerSecond===null&&r.inputSha256===null&&r.outputSha256===null&&typeof r.reason==='string'&&r.reason.length>0)return{valid:true,status:'GAP',metric:0,reason:r.reason};
 return fail('live_receipt_status_or_metrics_invalid');
}
function evaluateLiveInferenceReceipt(r,commit,tree){const c=verifyLiveInferenceReceipt(r,commit,tree);if(!c.valid)return blocked('LIVE_INFERENCE_RECEIPT_INVALID',commit,tree,null,[c.reason]);if(c.status==='GAP')return blocked('LIVE_INFERENCE_PROBE_GAP',commit,tree,r,[c.reason]);return{schema:'heavenzfire.inference-throughput-evidence.v1',status:'PASS',reason:null,errors:[],metric:c.metric,sourceCommitSha:commit,sourceTreeSha:tree,liveReceipt:r,liveReceiptSha256:sha256(Buffer.from(canonical(r))),modelPulls:0,externalNetworkCalls:0,spendUsd:0};}
function inspectLiveInferenceReceipt(file,commit,tree){if(!file)return blocked('LIVE_INFERENCE_RECEIPT_NOT_PROVIDED',commit,tree);let r;try{r=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return blocked('LIVE_INFERENCE_RECEIPT_UNREADABLE',commit,tree);}return evaluateLiveInferenceReceipt(r,commit,tree);}
function verifyInferenceEvidence(e,commit,tree){
 if(!e||typeof e!=='object'||e.schema!=='heavenzfire.inference-throughput-evidence.v1')return{valid:false,reason:'evidence_shape_invalid'};
 if(e.sourceCommitSha!==commit||e.sourceTreeSha!==tree||e.modelPulls!==0||e.externalNetworkCalls!==0||e.spendUsd!==0)return{valid:false,reason:'evidence_commit_or_policy_mismatch'};
 if(e.liveReceipt===null){const ok=e.status==='BLOCKED'&&e.metric===0&&e.liveReceiptSha256===null&&['LIVE_INFERENCE_RECEIPT_NOT_PROVIDED','LIVE_INFERENCE_RECEIPT_UNREADABLE'].includes(e.reason);return{valid:ok,reason:ok?null:'blocked_evidence_inconsistent'};}
 if(e.liveReceiptSha256!==sha256(Buffer.from(canonical(e.liveReceipt))))return{valid:false,reason:'live_receipt_evidence_digest_mismatch'};
 const c=verifyLiveInferenceReceipt(e.liveReceipt,commit,tree);if(!c.valid)return{valid:false,reason:c.reason};
 if(e.status==='BLOCKED')return{valid:c.status==='GAP'&&e.reason==='LIVE_INFERENCE_PROBE_GAP'&&e.metric===0,reason:'blocked_evidence_inconsistent'};
 if(e.status==='PASS')return{valid:c.status==='PASS'&&e.metric===c.metric&&e.reason===null,reason:'pass_evidence_inconsistent'};
 return{valid:false,reason:'evidence_status_invalid'};
}
module.exports={canonical,sha256,isLoopback,verifyLiveInferenceReceipt,evaluateLiveInferenceReceipt,inspectLiveInferenceReceipt,verifyInferenceEvidence};
