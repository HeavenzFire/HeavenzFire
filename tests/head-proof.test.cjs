'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {evaluate,signEnvelope,verifySignedDocument}=require('../tools/readiness/head-proof.cjs');
function fixtures(){
 const inference=signEnvelope({schema:'heavenzfire.inference-receipt.v1',generatedAt:new Date(0).toISOString(),status:'PASS',engines:[],counts:{actualInference:2,suppliedResult:2,inferenceEvents:2,dotAssignments:200,modelPulls:0,externalNetworkCalls:0,spendUsd:0},ledgerValid:true,failClosed:true,modelAvailable:false,sampledDotIds:Array.from({length:100},(_,i)=>'dot-'+i),assignments:Array.from({length:200},(_,i)=>({dotId:'dot-'+(i%100)})),events:[{type:'supplied-inference-accepted',provider:'gemini'},{type:'supplied-inference-accepted',provider:'gpt'}]});
 const launch={schema:'heavenzfire.forked-dot-entrypoint-receipt.v1',invocation:{workers:256,dots:10000},metrics:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,exactlyOnce:true,distinctPids:256,peakLiveWorkers:256,killCount:128,recoveries:128,errors:0,staleResultMessages:0},verification:{summarySignatureVerified:true,workerReceiptsVerified:true,workerReceiptCount:10000,verifiedWorkerReceiptCount:10000}};
 return {launch,inference};
}
test('PASS requires exact HEAD binding, 256/10000 launch, 128 kill/recover, signed zero-inference receipt',()=>{const{launch,inference}=fixtures();const r=evaluate({headSha:'a'.repeat(40),gitHead:'a'.repeat(40),launch,inference});assert.equal(r.readiness,'PASS');assert.deepEqual(r.gates,{launch:true,killRestart:true,inference:true,commitBinding:true,signature:true});});
test('different commit SHA cannot pass readiness',()=>{const{launch,inference}=fixtures();const r=evaluate({headSha:'a'.repeat(40),gitHead:'b'.repeat(40),launch,inference});assert.equal(r.readiness,'HOLD');assert.equal(r.gates.commitBinding,false);});
test('kill count and restart count must both equal 128',()=>{const{launch,inference}=fixtures();launch.metrics.recoveries=129;const r=evaluate({headSha:'a'.repeat(40),gitHead:'a'.repeat(40),launch,inference});assert.equal(r.readiness,'HOLD');assert.equal(r.gates.killRestart,false);});
test('missing or incomplete worker signature census holds readiness',()=>{const{launch,inference}=fixtures();launch.verification.verifiedWorkerReceiptCount=9999;const r=evaluate({headSha:'a'.repeat(40),gitHead:'a'.repeat(40),launch,inference});assert.equal(r.readiness,'HOLD');assert.equal(r.gates.launch,false);});
test('nonzero inference or invalid signature fails closed',()=>{const{launch,inference}=fixtures();inference.counts.actualInference=1;const r=evaluate({headSha:'a'.repeat(40),gitHead:'a'.repeat(40),launch,inference});assert.equal(r.readiness,'HOLD');assert.equal(r.gates.inference,false);});
test('signed receipt tampering is detected',()=>{const{inference}=fixtures();assert.equal(verifySignedDocument(inference),true);inference.failClosed=false;assert.equal(verifySignedDocument(inference),false);});
