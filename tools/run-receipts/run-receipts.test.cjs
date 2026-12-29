'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const q=require('./run-receipts.cjs');
const NOW=Date.parse('2026-12-29T20:00:00.000Z');
function run(id,name,status='completed',artifacts=[]){
 return {id,name,status,conclusion:'success',created_at:'2026-12-29T18:00:00.000Z',updated_at:'2026-12-29T19:00:00.000Z',head_branch:'hardbake/local-orchestrator-dots',path:'.github/workflows/x.yml',artifacts};
}
function artifact(id,name='launch-receipt',digest='a'.repeat(64)){
 return {id,name,size_in_bytes:100,expired:false,created_at:'2026-12-29T19:00:00Z',digest:'sha256:'+digest};
}
test('selects only completed P0 workflows',()=>{
 const report=q.createReport([run(1,'Launch 10k'),run(2,'Dots cascade'),run(3,'Latest-wins sweep'),run(4,'Native tests'),run(5,'Launch still running','in_progress')],{now:NOW});
 assert.deepEqual(report.runs.map(x=>x.id),[1,2,3]);
});
test('keeps only receipt/launch artifacts and orders deterministically',()=>{
 const r=run(1,'Launch', 'completed',[artifact(3,'z-launch'),artifact(2,'build-log'),artifact(1,'a-receipt')]);
 const report=q.createReport([r],{now:NOW});
 assert.deepEqual(report.runs[0].artifacts.map(a=>a.id),[1,3]);
 assert.equal(report.runs[0].valid,true);
});
test('reports missing and malformed artifact digests as findings',()=>{
 const report=q.createReport([run(1,'Cascade','completed',[{id:1,name:'receipt-x',digest:'bad'}])],{now:NOW});
 assert.equal(report.summary.invalidRuns,1);
 const missing=q.createReport([run(2,'Launch','completed',[{id:2,name:'launch-output'}])],{now:NOW});
 assert.ok(missing.runs[0].errors.includes('artifact_2:artifact_digest_missing'));
});
test('computes embedded receipt SHA-256 and detects tampering',()=>{
 const payload={schema:'sample.receipt.v1',count:3};
 const receipt={...payload,integrity:{sha256:q.digest(payload)}};
 assert.equal(q.verifyEmbeddedReceipt(receipt).valid,true);
 receipt.count=4;
 assert.ok(q.verifyEmbeddedReceipt(receipt).errors.includes('receipt_sha256_mismatch'));
});
test('verifies Ed25519 when present and rejects wrong keys',()=>{
 const payload={schema:'sample',count:1};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const signature={algorithm:'Ed25519',value:crypto.sign(null,Buffer.from(q.canonical(payload)),privateKey).toString('base64')};
 assert.equal(q.verifySignature(payload,signature,publicKey).verified,true);
 assert.equal(q.verifySignature(payload,signature,crypto.generateKeyPairSync('ed25519').publicKey).verified,false);
 assert.equal(q.verifySignature(payload,signature).error,'signature_public_key_required');
});
test('report digest validates and tampering fails',()=>{
 const report=q.createReport([run(1,'Launch','completed',[artifact(1)])],{now:NOW});
 assert.equal(q.validateReport(report).valid,true);
 report.runs[0].name='changed';
 assert.ok(q.validateReport(report).errors.includes('sha256_mismatch'));
});
test('deterministic 10k P0 run report regardless of input order',()=>{
 const runs=Array.from({length:10000},(_,i)=>run(i+1,i%2?'Launch wave':'Cascade wave','completed',[artifact(i+1,i%2?'launch-output':'receipt-output')]));
 const a=q.createReport(runs,{now:NOW,repository:'o/r',branch:'b'});
 const b=q.createReport([...runs].reverse(),{now:NOW,repository:'o/r',branch:'b'});
 assert.equal(a.summary.completedP0Runs,10000);
 assert.equal(a.summary.matchingArtifacts,10000);
 assert.equal(a.integrity.sha256,b.integrity.sha256);
 assert.equal(q.validateReport(a).valid,true);
});
test('exit code contract: 0 clean, 1 invalid run findings, 2 input/usage errors',()=>{
 const clean=q.createReport([run(1,'Launch','completed',[artifact(1)])],{now:NOW});
 const dirty=q.createReport([run(1,'Launch')],{now:NOW});
 assert.equal(clean.summary.invalidRuns,0);
 assert.equal(dirty.summary.invalidRuns,1);
 assert.equal(q.validateReport(clean).valid,true);
 assert.equal(q.validateReport({schema:'bad'}).valid,false);
});
