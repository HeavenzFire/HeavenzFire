'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const {inspectBoundZdhEvidence,verifyBoundZdhEvidence}=require('./bound-evidence.cjs');
const root=path.resolve(__dirname,'../..');
const manifestPath=path.join(root,'production-freeze/manifest.json');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
const sourceHead=manifest.evidence.zdhLiveInferenceReceipt.sourceHead;
const bindingCommit=execFileSync('git',['log','-1','--format=%H','--','production-freeze/manifest.json'],{cwd:root,encoding:'utf8'}).trim();
const testedEvidenceHead=bindingCommit;
const currentTestedHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
test('pinned ZDH receipt verifies its exact evidence-only binding and derived throughput',()=>{
 const e=inspectBoundZdhEvidence(path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json'),path.join(root,'production-freeze/manifest.json'),bindingCommit,testedEvidenceHead);
 assert.equal(e.status,'PASS');assert.equal(e.sourceHead,sourceHead);assert.equal(e.bindingCommit,bindingCommit);assert.equal(e.testedEvidenceHead,testedEvidenceHead);
 assert.equal(e.cryptographicallyVerified,true);assert.equal(e.exactHeadBound,true);assert.equal(e.evidenceOnlyBinding,true);
 assert.ok(e.derivedTokensPerSecond>0);
 assert.equal(verifyBoundZdhEvidence(e,bindingCommit,sourceHead,testedEvidenceHead).valid,true);
 assert.equal(verifyBoundZdhEvidence(e,bindingCommit,sourceHead,currentTestedHead).valid,currentTestedHead===bindingCommit,'stale evidence binding must not be accepted for a later code head');
});
test('ZDH receipt digest, binding, signer, and throughput tampering are rejected',()=>{
 const e=inspectBoundZdhEvidence(path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json'),path.join(root,'production-freeze/manifest.json'),bindingCommit,testedEvidenceHead);
 for(const patch of [
  {receiptFileSha256:'0'.repeat(64)},
  {bindingCommit:'f'.repeat(40)},
  {sourceHead:'f'.repeat(40)},
  {testedEvidenceHead:'f'.repeat(40)},
  {signer:'untrusted'},
  {derivedTokensPerSecond:0},
  {receiptFileBase64:Buffer.from('{}').toString('base64')}
 ]) assert.equal(verifyBoundZdhEvidence({...e,...patch},bindingCommit,sourceHead,testedEvidenceHead).valid,false,JSON.stringify(patch));
 assert.equal(verifyBoundZdhEvidence(e,bindingCommit,sourceHead,'f'.repeat(40)).valid,false,'binding commit must equal exact tested head');
});
