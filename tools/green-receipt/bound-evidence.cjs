'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const zdh=require('../inference-mesh/verify-zdh-live-inference-receipt.cjs');
function inspectBoundZdhEvidence(receiptFile,manifestFile,bindingCommit,testedEvidenceHead=bindingCommit){
 const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8')),b=manifest.evidence&&manifest.evidence.zdhLiveInferenceReceipt;
 if(!b||!b.receiptFileSha256||!b.sourceHead)throw new Error('zdh_manifest_binding_missing');
 const raw=fs.readFileSync(receiptFile),receipt=JSON.parse(raw.toString('utf8'));
 const checked=zdh.verifyFile(receiptFile,bindingCommit,b.receiptFileSha256,{codeAncestorHead:b.sourceHead,claimedFileSha256:b.receiptFileSha256Claimed,testedEvidenceHead});
 if(!checked.valid||checked.status!=='PASS'||checked.exactHeadBound!==true||checked.evidenceOnlyBinding!==true)throw new Error('zdh_bound_receipt_not_verified:'+JSON.stringify(checked));
 return{schema:'heavenzfire.bound-zdh-live-inference-evidence.v1',status:'PASS',sourceHead:b.sourceHead,bindingCommit,testedEvidenceHead,signer:checked.signer,canonicalSha256:checked.canonicalSha256,receiptFileSha256:checked.actualFileSha256,derivedTokensPerSecond:checked.derivedTokensPerSecond,cryptographicallyVerified:true,exactHeadBound:true,evidenceOnlyBinding:true,changedPaths:checked.changedPaths,receipt,receiptFileBase64:raw.toString('base64')};
}
function verifyBoundZdhEvidence(e,bindingCommit,sourceHead,testedEvidenceHead){
 const fail=reason=>({valid:false,reason});
 if(!/^[a-f0-9]{40}$/.test(bindingCommit||'')||!/^[a-f0-9]{40}$/.test(sourceHead||'')||!/^[a-f0-9]{40}$/.test(testedEvidenceHead||''))return fail('zdh_commit_identity_invalid');
 if(!e||e.schema!=='heavenzfire.bound-zdh-live-inference-evidence.v1'||e.status!=='PASS'||e.bindingCommit!==bindingCommit||e.sourceHead!==sourceHead||e.testedEvidenceHead!==testedEvidenceHead||e.cryptographicallyVerified!==true||e.exactHeadBound!==true||e.evidenceOnlyBinding!==true||e.signer!==zdh.TRUSTED_SIGNER)return fail('zdh_evidence_shape_or_binding_invalid');
 let raw,receipt;try{raw=Buffer.from(e.receiptFileBase64,'base64');receipt=JSON.parse(raw.toString('utf8'));}catch{return fail('zdh_receipt_bytes_invalid');}
 if(!raw.length||crypto.createHash('sha256').update(raw).digest('hex')!==e.receiptFileSha256||JSON.stringify(receipt)!==JSON.stringify(e.receipt))return fail('zdh_receipt_file_digest_mismatch');
 const checked=zdh.verifyBinding(receipt,bindingCommit,sourceHead,testedEvidenceHead);
 if(!checked.valid||checked.status!=='PASS'||checked.canonicalSha256!==e.canonicalSha256||checked.derivedTokensPerSecond!==e.derivedTokensPerSecond||checked.signer!==e.signer||JSON.stringify(checked.changedPaths)!==JSON.stringify(e.changedPaths))return fail('zdh_receipt_signature_or_diff_invalid');
 return{valid:true,status:'PASS',metric:checked.derivedTokensPerSecond,sourceHead,bindingCommit,testedEvidenceHead};
}
module.exports={inspectBoundZdhEvidence,verifyBoundZdhEvidence};
