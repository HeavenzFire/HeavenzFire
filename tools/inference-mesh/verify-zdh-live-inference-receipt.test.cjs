'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {verify,verifyBinding,verifyFile,EVIDENCE_ONLY_PATHS}=require('./verify-zdh-live-inference-receipt.cjs');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json'),'utf8'));
const sourceHead='2a676d357f9ddd3b5b45bf289393030d9b1cf73e';
const bindingCommit='b'.repeat(40),bindingPaths=[...EVIDENCE_ONLY_PATHS];
test('fresh receipt signature, canonical hash, model/blob and exact source head verify',()=>{const r=verify(fixture,sourceHead);assert.equal(r.valid,true);assert.equal(r.status,'PASS');assert.equal(r.canonicalSha256,'de7a8be40568eddd2ff9ae078faf853446787fcee265d7cb25e2399d76fe7e2e');});
test('evidence-only binding requires source_head to be immediate parent',()=>{const r=verifyBinding(fixture,bindingCommit,sourceHead,bindingPaths);assert.equal(r.valid,true);assert.equal(r.evidenceOnlyBinding,true);});
test('rejects tampered payload',()=>{const r=structuredClone(fixture);r.payload.predicted_per_second+=1;assert.equal(verify(r,sourceHead).valid,false);});
test('rejects tampered Ed25519 signature',()=>{const r=structuredClone(fixture);r.signature_base64='A'.repeat(88);assert.equal(verify(r,sourceHead).valid,false);});
test('rejects tampered canonical hash',()=>{const r=structuredClone(fixture);r.canonical_sha256='0'.repeat(64);assert.equal(verify(r,sourceHead).valid,false);});
test('rejects tampered source_head even when caller expects the tampered value',()=>{const r=structuredClone(fixture);r.payload.source_head='c615164fcefec821071e48ad8e152355fec83d48';assert.equal(verify(r,sourceHead).valid,false);});
test('rejects a receipt whose source_head is not the binding commit immediate parent',()=>{const r=verifyBinding(fixture,bindingCommit,'c615164fcefec821071e48ad8e152355fec83d48',bindingPaths);assert.equal(r.valid,false);assert.equal(r.reason,'source_head_not_immediate_parent');});
test('rejects any non-evidence code diff after source_head',()=>{const r=verifyBinding(fixture,bindingCommit,sourceHead,[...bindingPaths,'UnifiedField/LocalOrchestrator/swarm-advance.cjs']);assert.equal(r.valid,false);assert.equal(r.reason,'binding_diff_contains_non_evidence_or_unexpected_path');});
test('rejects missing or unexpected evidence paths in binding diff',()=>{const r=verifyBinding(fixture,bindingCommit,sourceHead,bindingPaths.slice(1));assert.equal(r.valid,false);});
test('stored receipt file hash is bound to the manifest value',()=>{const file=path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json');const r=verifyFile(file,bindingCommit,cryptoHash(fs.readFileSync(file)),{parentHead:sourceHead,changedPaths:bindingPaths});assert.equal(r.valid,true);assert.equal(r.status,'PASS');});
test('stored receipt file tampering fails its manifest file hash',()=>{const file=path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json');const r=verifyFile(file,bindingCommit,'0'.repeat(64),{parentHead:sourceHead,changedPaths:bindingPaths});assert.equal(r.valid,false);assert.equal(r.reason,'receipt_file_hash_mismatch');});
function cryptoHash(bytes){return require('node:crypto').createHash('sha256').update(bytes).digest('hex');}
