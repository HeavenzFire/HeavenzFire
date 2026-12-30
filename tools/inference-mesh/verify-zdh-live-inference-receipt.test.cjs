'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {verify,validateEvidenceOnlyPaths,validateThroughput,EVIDENCE_ONLY_PATHS,verifyFile}=require('./verify-zdh-live-inference-receipt.cjs');
const receiptPath=path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json');
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../../production-freeze/manifest.json'),'utf8'));
const evidence=manifest.evidence.zdhLiveInferenceReceipt;
const fixture=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
const sourceHead=evidence.sourceHead;
const rawReceipt=fs.readFileSync(receiptPath);
const actualFileSha256=crypto.createHash('sha256').update(rawReceipt).digest('hex');
test('pinned signer, signature, manifest canonical hash, model/blob and manifest throughput verify',()=>{
 const r=verify(fixture,sourceHead);
 assert.equal(r.valid,true);assert.equal(r.status,'PASS');
 assert.equal(r.canonicalSha256,evidence.canonicalSha256);
 assert.equal(fixture.canonical_sha256,evidence.canonicalSha256);
 assert.ok(Math.abs(r.derivedTokensPerSecond-evidence.predictedPerSecond)<1e-9);
});
test('manifest-derived receipt file hash is verified and a tampered claim is rejected',()=>{
 assert.equal(actualFileSha256,evidence.receiptFileSha256);
 assert.equal(evidence.receiptFileSha256Claimed,actualFileSha256);
 assert.equal(evidence.receiptFileSha256ClaimIndependentlyVerified,true);
 const binding=verifyFile(receiptPath,'687e63550055183ca0865fb60fb0f5f76a24706a',evidence.receiptFileSha256,{codeAncestorHead:sourceHead,claimedFileSha256:evidence.receiptFileSha256Claimed});
 assert.equal(binding.actualFileSha256,evidence.receiptFileSha256);
 assert.equal(binding.expectedFileSha256,evidence.receiptFileSha256);
 assert.equal(binding.claimedFileSha256,actualFileSha256);
 assert.equal(binding.claimMatchesActual,true);
 assert.equal(binding.fileHashClaimDiscrepancy,null);
 assert.equal(binding.valid,true);
 assert.equal(binding.status,'PASS');
 assert.match(binding.fileHashPolicy,/manifest\\.receiptFileSha256 is authoritative/);
 const tamperedClaim=verifyFile(receiptPath,'687e63550055183ca0865fb60fb0f5f76a24706a',evidence.receiptFileSha256,{codeAncestorHead:sourceHead,claimedFileSha256:'0'.repeat(64)});
 assert.equal(tamperedClaim.actualFileSha256,actualFileSha256);
 assert.equal(tamperedClaim.claimMatchesActual,false);
 assert.equal(tamperedClaim.fileHashClaimDiscrepancy.status,'MISMATCH_RETAINED');
 assert.equal(tamperedClaim.valid,true);
});
test('rejects tampered payload and canonical digest',()=>{
 const r=structuredClone(fixture);r.payload.tokens_predicted++;assert.equal(verify(r,sourceHead).valid,false);
 r.canonical_sha256='0'.repeat(64);assert.equal(verify(r,sourceHead).valid,false);
});
test('rejects tampered Ed25519 signature',()=>{const r=structuredClone(fixture);r.signature_base64='A'.repeat(88);assert.equal(verify(r,sourceHead).valid,false);});
test('rejects receipt-supplied signer key substitution',()=>{const r=structuredClone(fixture);r.public_key_pem='-----BEGIN PUBLIC KEY-----\\nAAAA\\n-----END PUBLIC KEY-----\\n';assert.equal(verify(r,sourceHead).reason,'trusted_signer_identity_or_key_mismatch');});
test('rejects wrong signer identity',()=>{const r=structuredClone(fixture);r.payload.signer='untrusted';assert.equal(verify(r,sourceHead).reason,'trusted_signer_identity_or_key_mismatch');});
test('rejects interval throughput mismatch independently of receipt signature validation',()=>{
 const p=structuredClone(fixture.payload),expectedRate=validateThroughput(fixture.payload).derivedTokensPerSecond;
 p.predicted_per_second=100;const result=validateThroughput(p);
 assert.equal(result.valid,false);assert.ok(Math.abs(result.derivedTokensPerSecond-expectedRate)<1e-9);
});
test('rejects model, blob, engine, route, token, network and spend tampering',()=>{
 for(const [k,v] of [['model','other'],['model_blob_sha256','0'.repeat(64)],['engine','other'],['endpoint','https://example.invalid'],['tokens_evaluated',0],['network','internet'],['spend_usd',1]]){
  const r=structuredClone(fixture);r.payload[k]=v;assert.equal(verify(r,sourceHead).valid,false,k);
 }
});
test('source-head mismatch is HOLD, never PASS',()=>{const r=verify(fixture,'c'.repeat(40));assert.equal(r.status,'HOLD');assert.equal(r.exactHeadBound,false);});
test('evidence-only path policy accepts the exact declared paths',()=>{assert.equal(validateEvidenceOnlyPaths(EVIDENCE_ONLY_PATHS).valid,true);});
test('evidence-only path policy rejects code, missing and unexpected paths',()=>{
 for(const paths of [[...EVIDENCE_ONLY_PATHS,'src/app.cjs'],EVIDENCE_ONLY_PATHS.slice(1),[...EVIDENCE_ONLY_PATHS,'extra.json']])assert.equal(validateEvidenceOnlyPaths(paths).valid,false);
});
