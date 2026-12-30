'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {inspectBoundZdhEvidence,verifyBoundZdhEvidence}=require('./bound-evidence.cjs');
const root=path.resolve(__dirname,'../..');
const bindingCommit='6a64cde9d1b180bd7205e25a881486e723a27987';
const sourceHead='20f28cae0cd36ddc7c6258eabe44709587c4f174';
test('pinned ZDH receipt verifies its exact evidence-only binding and derived throughput',()=>{
 const e=inspectBoundZdhEvidence(path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json'),path.join(root,'production-freeze/manifest.json'),bindingCommit);
 assert.equal(e.status,'PASS');assert.equal(e.sourceHead,sourceHead);assert.equal(e.bindingCommit,bindingCommit);
 assert.equal(e.cryptographicallyVerified,true);assert.equal(e.exactHeadBound,true);assert.equal(e.evidenceOnlyBinding,true);
 assert.ok(e.derivedTokensPerSecond>0);
 assert.equal(verifyBoundZdhEvidence(e,bindingCommit,sourceHead).valid,true);
});
test('ZDH receipt digest, binding, signer, and throughput tampering are rejected',()=>{
 const e=inspectBoundZdhEvidence(path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json'),path.join(root,'production-freeze/manifest.json'),bindingCommit);
 for(const patch of [
  {receiptFileSha256:'0'.repeat(64)},
  {bindingCommit:'f'.repeat(40)},
  {sourceHead:'f'.repeat(40)},
  {signer:'untrusted'},
  {derivedTokensPerSecond:0},
  {receiptFileBase64:Buffer.from('{}').toString('base64')}
 ]) assert.equal(verifyBoundZdhEvidence({...e,...patch},bindingCommit,sourceHead).valid,false,JSON.stringify(patch));
});
