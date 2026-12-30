'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const EVIDENCE_ONLY_PATHS=['production-freeze/evidence/zdh-live-inference-receipt.v1.json','production-freeze/manifest.json','tools/inference-mesh/verify-zdh-live-inference-receipt.cjs','tools/inference-mesh/verify-zdh-live-inference-receipt.test.cjs'].sort();
function verify(r,expectedHead){
 const fail=reason=>({valid:false,status:'FAIL',reason});
 if(!r||typeof r!=='object'||!r.payload)return fail('receipt_shape_invalid');
 const p=r.payload;
 if(p.schema!=='heavenzfire.live-inference-receipt.v1'||!/^[a-f0-9]{40}$/.test(p.source_head||''))return fail('receipt_payload_or_source_head_invalid');
 if(r.canonicalization!=='Node JSON.stringify(payload) insertion order, Ed25519 over UTF-8 bytes')return fail('canonicalization_invalid');
 const bytes=Buffer.from(JSON.stringify(p),'utf8'),digest=crypto.createHash('sha256').update(bytes).digest('hex');
 if(digest!==r.canonical_sha256)return fail('canonical_hash_mismatch');
 let signatureValid=false;try{const key=crypto.createPublicKey(r.public_key_pem),signature=Buffer.from(r.signature_base64,'base64');signatureValid=signature.length===64&&crypto.verify(null,bytes,key,signature);}catch{}
 if(!signatureValid||r.verify!==true)return fail('ed25519_signature_invalid');
 if(p.model!=='qwen2.5:0.5b'||p.model_blob_sha256!=='c5396e06af294bd101b30dce59131a76d2b773e76950acc870eda801d3ab0515'||p.engine!=='llama-server (Ollama-bundled llama.cpp)'||p.endpoint!=='127.0.0.1:18080/completion'||p.tokens_predicted!==100||!Number.isFinite(p.predicted_per_second)||p.predicted_per_second<=0||p.network!=='loopback-only'||p.spend_usd!==0)return fail('receipt_claims_invalid');
 if(!/^[a-f0-9]{40}$/.test(expectedHead||''))return fail('expected_head_invalid');
 const base={valid:true,cryptographicallyVerified:true,sourceHead:p.source_head,expectedHead,canonicalSha256:digest,sourceFileSha256Claimed:r.file_sha256,sourceFileSha256IndependentlyVerified:false};
 return p.source_head===expectedHead?{...base,status:'PASS',reason:null,exactHeadBound:true}:{...base,status:'HOLD',reason:'source_head_mismatch',exactHeadBound:false};
}
function verifyBinding(r,bindingCommit,codeAncestorHead,changedPaths){
 const fail=reason=>({valid:false,status:'FAIL',reason});
 if(!/^[a-f0-9]{40}$/.test(bindingCommit||'')||!/^[a-f0-9]{40}$/.test(codeAncestorHead||''))return fail('binding_commit_or_code_ancestor_invalid');
 if(!Array.isArray(changedPaths))return fail('binding_changed_paths_required');
 const paths=[...new Set(changedPaths.map(String))].sort();
 if(paths.length!==EVIDENCE_ONLY_PATHS.length||paths.some((p,i)=>p!==EVIDENCE_ONLY_PATHS[i]))return fail('binding_diff_contains_non_evidence_or_unexpected_path');
 if(!r?.payload||r.payload.source_head!==codeAncestorHead)return fail('source_head_not_immediate_code_ancestor');
 const checked=verify(r,codeAncestorHead);
 if(!checked.valid||checked.status!=='PASS')return checked;
 return {...checked,bindingCommit,codeAncestorHead,evidenceOnlyBinding:true,changedPaths:paths};
}
function verifyFile(file,bindingCommit,expectedFileSha256,{codeAncestorHead,changedPaths}={}){
 const raw=fs.readFileSync(file),actualFileSha256=crypto.createHash('sha256').update(raw).digest('hex');
 if(actualFileSha256!==expectedFileSha256)return{valid:false,status:'FAIL',reason:'receipt_file_hash_mismatch',actualFileSha256,expectedFileSha256};
 const result=verifyBinding(JSON.parse(raw.toString('utf8')),bindingCommit,codeAncestorHead,changedPaths);
 return {...result,actualFileSha256,expectedFileSha256};
}
if(require.main===module){
 const[file,bindingCommit]=process.argv.slice(2);
 if(!file||!bindingCommit)throw Error('usage: verify-zdh-live-inference-receipt.cjs receipt.json binding-commit');
 const manifest=JSON.parse(fs.readFileSync('production-freeze/manifest.json','utf8'));
 const evidence=manifest.evidence?.zdhLiveInferenceReceipt,expected=evidence?.receiptFileSha256,codeAncestorHead=evidence?.sourceHead;
 if(!expected||!codeAncestorHead)throw Error('manifest_receipt_binding_missing');
 execFileSync('git',['merge-base','--is-ancestor',codeAncestorHead,bindingCommit]);
 const changedPaths=execFileSync('git',['diff','--name-only',codeAncestorHead,bindingCommit],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean);
 const result=verifyFile(file,bindingCommit,expected,{codeAncestorHead,changedPaths});
 console.log(JSON.stringify(result));
 if(!result.valid||result.status!=='PASS')process.exitCode=1;
}
module.exports={verify,verifyBinding,verifyFile,EVIDENCE_ONLY_PATHS};
