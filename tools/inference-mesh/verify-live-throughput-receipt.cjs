'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function verifyReceipt(receipt,expectedCommit,expectedTree){
 if(!receipt||typeof receipt!=='object')throw new Error('receipt_missing');
 const {signing,...unsigned}=receipt;
 if(!signing||signing.algorithm!=='Ed25519'||typeof signing.publicKey!=='string'||typeof signing.signature!=='string')throw new Error('receipt_signature_missing');
 const ok=crypto.verify(null,Buffer.from(canonical(unsigned)),crypto.createPublicKey(signing.publicKey),Buffer.from(signing.signature,'base64'));
 if(!ok||signing.verified!==true)throw new Error('receipt_signature_invalid');
 if(receipt.status!=='PASS')throw new Error('local_live_throughput_status_not_PASS');
 if(receipt.sourceCommitSha!==expectedCommit||receipt.sourceTreeSha!==expectedTree)throw new Error('local_receipt_source_mismatch');
 if(receipt.source!=='local-engine'||receipt.engine!=='ollama'||receipt.runtimeEndpoint!=='http://127.0.0.1:11434')throw new Error('receipt_not_from_expected_loopback_ollama');
 if(receipt.modelId!=='qwen2.5:0.5b')throw new Error('unexpected_local_model_id');
 if(receipt.liveInferenceCount!==1||receipt.suppliedResultCount!==0||receipt.requestedTokenCount!==100||receipt.tokenCount!==100)throw new Error('receipt_generation_count_mismatch');
 if(!Number.isFinite(receipt.latencyMs)||receipt.latencyMs<=0||!Number.isFinite(receipt.requestLatencyMs)||receipt.requestLatencyMs<=0||!Number.isFinite(receipt.tokensPerSecond)||receipt.tokensPerSecond<=0)throw new Error('receipt_throughput_metrics_invalid');
 if(!/^[a-f0-9]{64}$/.test(receipt.inputSha256||'')||!/^[a-f0-9]{64}$/.test(receipt.outputSha256||''))throw new Error('receipt_content_hash_missing');
 if(receipt.modelPulls!==0||receipt.externalNetworkCalls!==0||receipt.spendUsd!==0)throw new Error('zero_pull_network_spend_policy_violated');
 return {status:'PASS',sourceCommitSha:receipt.sourceCommitSha,sourceTreeSha:receipt.sourceTreeSha,engine:receipt.engine,modelId:receipt.modelId,liveInferenceCount:receipt.liveInferenceCount,tokenCount:receipt.tokenCount,latencyMs:receipt.latencyMs,requestLatencyMs:receipt.requestLatencyMs,tokensPerSecond:receipt.tokensPerSecond,modelPulls:0,externalNetworkCalls:0,spendUsd:0,signatureVerified:true};
}
if(require.main===module){const [file,commit,tree]=process.argv.slice(2);if(!file||!commit||!tree)throw new Error('usage: verify-live-throughput-receipt.cjs receipt.json commit tree');const receipt=JSON.parse(fs.readFileSync(file,'utf8'));const actualTree=execFileSync('git',['rev-parse','HEAD^{tree}'],{encoding:'utf8'}).trim();if(actualTree!==tree)throw new Error('hosted_checkout_tree_mismatch');console.log(JSON.stringify(verifyReceipt(receipt,commit,tree),null,2));}
module.exports={verifyReceipt};
