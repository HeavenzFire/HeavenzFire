'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const TRUSTED_SIGNER='ZDH evidence key';
const TRUSTED_PUBLIC_KEY_PEM='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA1o66qILe3j9qtT5eXM+7/JC+Hysspu2YSL45WbQhKvA=\n-----END PUBLIC KEY-----\n';
const EVIDENCE_ONLY_PATHS=['production-freeze/evidence/zdh-live-inference-receipt.v1.json','production-freeze/manifest.json'].sort();
function fail(reason,extra={}){return{valid:false,status:'FAIL',reason,...extra};}
function validateThroughput(p){
 if(!p||!Number.isFinite(p.tokens_predicted)||!Number.isFinite(p.predicted_ms)||p.predicted_ms<=0||!Number.isFinite(p.predicted_per_second))return{valid:false,derivedTokensPerSecond:null};
 const rate=(p.tokens_predicted-1)/(p.predicted_ms/1000),tolerance=Math.max(0.01,rate*0.001);
 return{valid:Math.abs(p.predicted_per_second-rate)<=tolerance,derivedTokensPerSecond:rate};
}
function verify(r,expectedHead){
 if(!r||typeof r!=='object'||!r.payload)return fail('receipt_shape_invalid');const p=r.payload;
 if(p.schema!=='heavenzfire.live-inference-receipt.v1'||!/^[a-f0-9]{40}$/.test(p.source_head||''))return fail('receipt_payload_or_source_head_invalid');
 if(r.canonicalization!=='Node JSON.stringify(payload) insertion order, Ed25519 over UTF-8 bytes')return fail('canonicalization_invalid');
 if(p.signer!==TRUSTED_SIGNER||r.public_key_pem!==TRUSTED_PUBLIC_KEY_PEM)return fail('trusted_signer_identity_or_key_mismatch');
 const bytes=Buffer.from(JSON.stringify(p),'utf8'),digest=crypto.createHash('sha256').update(bytes).digest('hex');
 if(digest!==r.canonical_sha256)return fail('canonical_hash_mismatch');
 let signatureValid=false;try{const signature=Buffer.from(r.signature_base64,'base64');signatureValid=signature.length===64&&crypto.verify(null,bytes,crypto.createPublicKey(TRUSTED_PUBLIC_KEY_PEM),signature);}catch{}
 if(!signatureValid||r.verify!==true)return fail('ed25519_signature_invalid');
 const throughput=validateThroughput(p),rate=throughput.derivedTokensPerSecond;
 if(p.model!=='qwen2.5:0.5b'||p.model_blob_sha256!=='c5396e06af294bd101b30dce59131a76d2b773e76950acc870eda801d3ab0515'||p.engine!=='llama-server (Ollama-bundled llama.cpp)'||p.endpoint!=='127.0.0.1:18080/completion'||p.tokens_predicted!==100||p.tokens_evaluated!==16||!throughput.valid||p.network!=='loopback-only'||p.spend_usd!==0)return fail('receipt_claims_or_interval_throughput_invalid',{derivedTokensPerSecond:Number.isFinite(rate)?rate:null});
 if(!/^[a-f0-9]{40}$/.test(expectedHead||''))return fail('expected_head_invalid');
 const base={valid:true,cryptographicallyVerified:true,sourceHead:p.source_head,expectedHead,canonicalSha256:digest,signer:TRUSTED_SIGNER,derivedTokensPerSecond:rate};
 return p.source_head===expectedHead?{...base,status:'PASS',reason:null,exactHeadBound:true}:{...base,status:'HOLD',reason:'source_head_mismatch',exactHeadBound:false};
}
function validateEvidenceOnlyPaths(changedPaths){
 if(!Array.isArray(changedPaths))return fail('binding_changed_paths_required');
 const paths=[...new Set(changedPaths.map(p=>String(p).replace(/\\/g,'/')))].sort();
 if(paths.length!==EVIDENCE_ONLY_PATHS.length||paths.some((p,i)=>p!==EVIDENCE_ONLY_PATHS[i]))return fail('binding_diff_contains_non_evidence_or_unexpected_path');
 return{valid:true,status:'PASS',changedPaths:paths,evidenceOnlyBinding:true};
}
function verifyBinding(r,bindingCommit,codeAncestorHead,testedEvidenceHead=bindingCommit){
 if(!/^[a-f0-9]{40}$/.test(bindingCommit||'')||!/^[a-f0-9]{40}$/.test(codeAncestorHead||'')||!/^[a-f0-9]{40}$/.test(testedEvidenceHead||''))return fail('binding_commit_or_code_ancestor_invalid');
 try{execFileSync('git',['merge-base','--is-ancestor',codeAncestorHead,bindingCommit],{stdio:'ignore'});}catch{return fail('code_ancestor_not_in_binding_history');}
 let changedPaths;try{changedPaths=execFileSync('git',['diff','--name-only',codeAncestorHead,bindingCommit],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean);}catch{return fail('git_diff_derivation_failed');}
 const pathCheck=validateEvidenceOnlyPaths(changedPaths);if(!pathCheck.valid)return pathCheck;
 try{execFileSync('git',['merge-base','--is-ancestor',bindingCommit,testedEvidenceHead],{stdio:'ignore'});}catch{return fail('binding_commit_not_ancestor_of_tested_head');}
 if(!r?.payload||r.payload.source_head!==codeAncestorHead)return fail('source_head_not_immediate_code_ancestor');
 const checked=verify(r,codeAncestorHead);if(!checked.valid||checked.status!=='PASS')return checked;
 return{...checked,bindingCommit,codeAncestorHead,testedEvidenceHead,evidenceOnlyBinding:true,changedPaths:pathCheck.changedPaths};
}
function verifyFile(file,bindingCommit,expectedFileSha256,{codeAncestorHead,claimedFileSha256,testedEvidenceHead=bindingCommit}={}){
 const raw=fs.readFileSync(file),actualFileSha256=crypto.createHash('sha256').update(raw).digest('hex');
 if(actualFileSha256!==expectedFileSha256)return fail('receipt_file_hash_mismatch',{actualFileSha256,expectedFileSha256,claimedFileSha256:claimedFileSha256||null});
 const claimPresent=typeof claimedFileSha256==='string'&&/^[a-f0-9]{64}$/.test(claimedFileSha256);
 const claimMatchesActual=claimPresent?claimedFileSha256===actualFileSha256:null;
 const fileHashClaimDiscrepancy=claimPresent&&!claimMatchesActual?{status:'MISMATCH_RETAINED',claimedFileSha256,actualFileSha256}:null;
 return{...verifyBinding(JSON.parse(raw.toString('utf8')),bindingCommit,codeAncestorHead,testedEvidenceHead),actualFileSha256,expectedFileSha256,claimedFileSha256:claimPresent?claimedFileSha256:null,claimMatchesActual,fileHashClaimDiscrepancy,fileHashPolicy:'manifest.receiptFileSha256 is authoritative for exact raw bytes; receiptFileSha256Claimed is informational and any mismatch is surfaced, never substituted'};
}
if(require.main===module){
 const[file,testedEvidenceHead]=process.argv.slice(2);if(!file||!testedEvidenceHead)throw Error('usage: verify-zdh-live-inference-receipt.cjs receipt.json tested-evidence-head');
 const manifest=JSON.parse(fs.readFileSync('production-freeze/manifest.json','utf8')),evidence=manifest.evidence?.zdhLiveInferenceReceipt;
 if(!evidence?.receiptFileSha256||!evidence?.sourceHead)throw Error('manifest_receipt_binding_missing');
 const bindingCommit=execFileSync('git',['log','-1','--format=%H','--','production-freeze/manifest.json'],{encoding:'utf8'}).trim();
 const result=verifyFile(file,bindingCommit,evidence.receiptFileSha256,{codeAncestorHead:evidence.sourceHead,claimedFileSha256:evidence.receiptFileSha256Claimed,testedEvidenceHead});
 console.log(JSON.stringify(result));if(!result.valid||result.status!=='PASS')process.exitCode=1;
}
module.exports={verify,verifyBinding,verifyFile,validateEvidenceOnlyPaths,validateThroughput,EVIDENCE_ONLY_PATHS,TRUSTED_SIGNER,TRUSTED_PUBLIC_KEY_PEM};
