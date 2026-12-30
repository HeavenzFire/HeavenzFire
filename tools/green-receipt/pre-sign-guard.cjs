'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {inspectBoundZdhEvidence}=require('./bound-evidence.cjs');
function git(root,args){return execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();}
function validateMacosEvidence(macosEvidence,expectedHead){
 const fail=reason=>{throw new Error('pre_sign_guard:'+reason);};
 if(!macosEvidence||typeof macosEvidence!=='object'||Array.isArray(macosEvidence))fail('macos_evidence_invalid');
 if(macosEvidence.status!=='PASS'||macosEvidence.headSha!==expectedHead||!Number.isSafeInteger(macosEvidence.runId)||macosEvidence.runId<=0||macosEvidence.node22!=='PASS'||macosEvidence.node24!=='PASS'||!Number.isSafeInteger(macosEvidence.node22JobId)||macosEvidence.node22JobId<=0||!Number.isSafeInteger(macosEvidence.node24JobId)||macosEvidence.node24JobId<=0)fail('macos_node22_node24_not_exact_head_pass');
 return macosEvidence;
}
function runPreSignGuard({root,expectedHead,checkoutHead,macosEvidenceFile}){
 const fail=reason=>{throw new Error('pre_sign_guard:'+reason);};
 if(!/^[a-f0-9]{40}$/.test(expectedHead||''))fail('expected_head_invalid');
 const actualCheckout=git(root,['rev-parse','HEAD']);
 if(actualCheckout!==checkoutHead)fail('checkout_head_changed');
 try{execFileSync('git',['merge-base','--is-ancestor',expectedHead,actualCheckout],{cwd:root,stdio:'ignore'});}catch{fail('expected_head_not_in_checkout_history');}
 const manifestFile=path.join(root,'production-freeze/manifest.json'),receiptFile=path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json');
 const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8')),binding=manifest.evidence&&manifest.evidence.zdhLiveInferenceReceipt;
 if(!binding||!/^[a-f0-9]{40}$/.test(binding.sourceHead||''))fail('source_head_unresolved');
 const sourceHead=binding.sourceHead;
 try{execFileSync('git',['cat-file','-e',sourceHead+'^{commit}'],{cwd:root,stdio:'ignore'});}catch{fail('source_head_not_resolvable');}
 const bindingCommit=git(root,['log','-1','--format=%H','--','production-freeze/manifest.json']);
 if(bindingCommit!==expectedHead)fail('binding_commit_not_exact_tested_head');
 const zdhEvidence=inspectBoundZdhEvidence(receiptFile,manifestFile,bindingCommit,expectedHead);
 if(zdhEvidence.sourceHead!==sourceHead||zdhEvidence.bindingCommit!==expectedHead||zdhEvidence.testedEvidenceHead!==expectedHead||zdhEvidence.evidenceOnlyBinding!==true)fail('zdh_binding_not_exact_evidence_only');
 if(!macosEvidenceFile)fail('macos_evidence_file_missing');
 let macosEvidence;try{macosEvidence=JSON.parse(fs.readFileSync(macosEvidenceFile,'utf8'));}catch{fail('macos_evidence_unreadable');}
 validateMacosEvidence(macosEvidence,expectedHead);
 return{sourceHead,bindingCommit,zdhEvidence,macosEvidence};
}
module.exports={runPreSignGuard,validateMacosEvidence};
