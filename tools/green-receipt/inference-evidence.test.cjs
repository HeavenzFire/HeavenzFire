'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {canonical,sha256,evaluateLiveInferenceReceipt,verifyInferenceEvidence,inspectLiveInferenceReceipt}=require('./inference-evidence.cjs');
const commit='a'.repeat(40),tree='b'.repeat(40);
function receipt(status='PASS',patch={}){
  const keys=crypto.generateKeyPairSync('ed25519');
  const pass=status==='PASS';
  const unsigned={schema:'heavenzfire.live-inference-throughput.v1',status,generatedAt:'2026-12-29T00:00:00.000Z',engine:'ollama',source:pass?'local-engine':'none',modelId:pass?'qwen2.5:0.5b':null,liveInferenceCount:pass?1:0,suppliedResultCount:0,latencyMs:pass?1000:null,tokenCount:pass?24:0,tokensPerSecond:pass?24:null,inputSha256:pass?'c'.repeat(64):null,outputSha256:pass?'d'.repeat(64):null,reason:pass?null:'inference_engine_unavailable:ollama:health_timeout',modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'one actual inference against an already-running loopback runtime; no model pulls or remote provider calls',runtimeEndpoint:'http://127.0.0.1:11434',sourceCommitSha:commit,sourceTreeSha:tree,...patch};
  const receiptSha256=sha256(Buffer.from(canonical(unsigned))),signedPayload={...unsigned,receiptSha256};
  const signature=crypto.sign(null,Buffer.from(canonical(signedPayload)),keys.privateKey).toString('base64');
  return{...signedPayload,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}};
}
test('real loopback Ollama inference yields digest- and commit-bound positive throughput evidence',()=>{const e=evaluateLiveInferenceReceipt(receipt(),commit,tree);assert.equal(e.status,'PASS');assert.equal(e.metric,24);assert.equal(verifyInferenceEvidence(e,commit,tree).valid,true);});
test('signed local-runtime GAP is valid evidence but remains BLOCKED at zero throughput',()=>{const e=evaluateLiveInferenceReceipt(receipt('GAP'),commit,tree);assert.equal(e.status,'BLOCKED');assert.equal(e.reason,'LIVE_INFERENCE_PROBE_GAP');assert.equal(e.metric,0);assert.equal(verifyInferenceEvidence(e,commit,tree).valid,true);});
test('missing live receipt is explicitly blocked',()=>{const e=inspectLiveInferenceReceipt(null,commit,tree);assert.equal(e.status,'BLOCKED');assert.equal(e.reason,'LIVE_INFERENCE_RECEIPT_NOT_PROVIDED');assert.equal(verifyInferenceEvidence(e,commit,tree).valid,true);});
test('tampered signature, non-loopback endpoint, and stale commit are rejected',()=>{const bad=receipt();bad.signing.signature=Buffer.alloc(64).toString('base64');assert.equal(evaluateLiveInferenceReceipt(bad,commit,tree).status,'BLOCKED');assert.equal(evaluateLiveInferenceReceipt(receipt('PASS',{runtimeEndpoint:'https://provider.example'}),commit,tree).status,'BLOCKED');assert.equal(evaluateLiveInferenceReceipt(receipt('PASS',{sourceCommitSha:'f'.repeat(40)}),commit,tree).status,'BLOCKED');});
test('outer evidence rejects modified signed receipt and digest',()=>{const e=evaluateLiveInferenceReceipt(receipt(),commit,tree);assert.equal(verifyInferenceEvidence({...e,liveReceiptSha256:'0'.repeat(64)},commit,tree).valid,false);const changed={...e,liveReceipt:{...e.liveReceipt,tokenCount:1}};assert.equal(verifyInferenceEvidence(changed,commit,tree).valid,false);});
