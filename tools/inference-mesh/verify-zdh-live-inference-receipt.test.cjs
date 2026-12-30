'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {verify,verifyFile}=require('./verify-zdh-live-inference-receipt.cjs');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json'),'utf8'));
const oldHead='c615164fcefec821071e48ad8e152355fec83d48',newHead='355bf815dc28b5b7e7de032904556e32e1ee96ff';
test('cryptographically verifies supplied receipt but holds for later HEAD',()=>{const r=verify(fixture,newHead);assert.equal(r.valid,true);assert.equal(r.status,'HOLD');assert.equal(r.reason,'source_head_mismatch');assert.equal(r.exactHeadBound,false);});
test('only exact signed source_head is eligible',()=>{const r=verify(fixture,oldHead);assert.equal(r.status,'PASS');assert.equal(r.exactHeadBound,true);});
test('rejects payload tampering',()=>{const r=structuredClone(fixture);r.payload.predicted_per_second+=1;assert.equal(verify(r,oldHead).valid,false);});
test('rejects signature tampering',()=>{const r=structuredClone(fixture);r.signature_base64='A'.repeat(88);assert.equal(verify(r,oldHead).valid,false);});
test('rejects canonical hash tampering',()=>{const r=structuredClone(fixture);r.canonical_sha256='0'.repeat(64);assert.equal(verify(r,oldHead).valid,false);});
test('rejects source_head tampering',()=>{const r=structuredClone(fixture);r.payload.source_head=newHead;assert.equal(verify(r,newHead).valid,false);});

test('stored receipt file hash is bound to the freeze manifest',()=>{
 const file=path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json');
 const r=verifyFile(file,newHead,'89c6af4088287790bdd2187cbd336915f4877d34e7a866139bb04407594498b8');
 assert.equal(r.valid,true);assert.equal(r.status,'HOLD');
});
test('stored receipt file tampering fails its manifest file hash',()=>{
 const file=path.join(__dirname,'../../production-freeze/evidence/zdh-live-inference-receipt.v1.json');
 const r=verifyFile(file,newHead,'0'.repeat(64));
 assert.equal(r.valid,false);assert.equal(r.reason,'receipt_file_hash_mismatch');
});
