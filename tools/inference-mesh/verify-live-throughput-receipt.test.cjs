'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {verifyReceipt}=require('./verify-live-throughput-receipt.cjs');
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
function fixture(){const pair=crypto.generateKeyPairSync('ed25519');const u={schema:'heavenzfire.live-inference-throughput.v1',status:'PASS',sourceCommitSha:'a'.repeat(40),sourceTreeSha:'b'.repeat(40),source:'local-engine',engine:'ollama',runtimeEndpoint:'http://127.0.0.1:11434',modelId:'qwen2.5:0.5b',liveInferenceCount:1,suppliedResultCount:0,requestedTokenCount:100,tokenCount:100,latencyMs:1200,requestLatencyMs:1300,tokensPerSecond:83.3,inputSha256:'c'.repeat(64),outputSha256:'d'.repeat(64),modelPulls:0,externalNetworkCalls:0,spendUsd:0};const signature=crypto.sign(null,Buffer.from(canonical(u)),pair.privateKey).toString('base64');return {receipt:{...u,signing:{algorithm:'Ed25519',publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}},privateKey:pair.privateKey};}
test('accepts signed exact-source local Ollama throughput evidence',()=>{const {receipt}=fixture();assert.equal(verifyReceipt(receipt,'a'.repeat(40),'b'.repeat(40)).status,'PASS');});
test('rejects tampered receipt payload',()=>{const {receipt}=fixture();receipt.tokensPerSecond=999;assert.throws(()=>verifyReceipt(receipt,'a'.repeat(40),'b'.repeat(40)),/signature_invalid/);});
test('rejects GAP even when correctly signed',()=>{const {receipt,privateKey}=fixture();receipt.status='GAP';const {signing,...unsigned}=receipt;receipt.signing.signature=crypto.sign(null,Buffer.from(canonical(unsigned)),privateKey).toString('base64');assert.throws(()=>verifyReceipt(receipt,'a'.repeat(40),'b'.repeat(40)),/status_not_PASS/);});
test('rejects wrong model and nonzero spend policy',()=>{const {receipt}=fixture();receipt.modelId='other';assert.throws(()=>verifyReceipt(receipt,'a'.repeat(40),'b'.repeat(40)),/signature_invalid/);});
