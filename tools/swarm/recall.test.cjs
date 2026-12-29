'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const cold=require('../../src/core/cold-storage.js'),recall=require('../../src/core/archive-recall.js');
const sk=crypto.generateKeyPairSync('ed25519'),rk=crypto.generateKeyPairSync('ed25519'),commitSha='a'.repeat(40),leaves=['1'.repeat(64),'2'.repeat(64),'3'.repeat(64)];
const pair=(a,b)=>crypto.createHash('sha256').update(Buffer.concat([Buffer.from(a,'hex'),Buffer.from(b,'hex')])).digest('hex');
const root=pair(pair(leaves[0],leaves[1]),pair(leaves[2],leaves[2]));
const index={indexId:'cold-001',commitSha,auditHash:'b'.repeat(64),entryCount:3,firstSeq:1,lastSeq:3,merkleRoot:root,decision:'ok',timestamp:'2026-12-29T11:00:00.000Z'};
index.signature=crypto.sign(null,cold.canonicalPayload(index),sk.privateKey).toString('base64');
const options={coldStorageIndex:index,publicKey:rk.publicKey,coldStoragePublicKey:sk.publicKey};
function make(overrides={}){const p={proofId:'recall-001',commitSha,coldStorageHash:recall.sha256(cold.canonicalPayload(index)),merkleRoot:root,leafHash:leaves[2],proofPath:[{hash:leaves[2],side:'right'},{hash:pair(leaves[0],leaves[1]),side:'left'}],decision:'ok',timestamp:'2026-12-29T11:01:00.000Z',...overrides};p.signature=recall.sign(p,rk.privateKey);return p;}
test('verifies leaf inclusion, cold-storage binding, and Ed25519 signatures',()=>{const p=make();assert.equal(recall.recomputeRoot(p.leafHash,p.proofPath),root);assert.equal(recall.verify(p,options).exitCode,0);});
test('rejects mismatched Merkle root',()=>assert.equal(recall.verify(make({merkleRoot:'f'.repeat(64)}),options).exitCode,2));
test('rejects empty proof path',()=>assert.equal(recall.verify(make({proofPath:[]}),options).exitCode,2));
test('rejects invalid proof and cold-storage signatures',()=>{const p=make();assert.equal(recall.verify({...p,signature:Buffer.alloc(64).toString('base64')},options).exitCode,2);assert.equal(recall.verify(p,{...options,coldStorageIndex:{...index,signature:Buffer.alloc(64).toString('base64')}}).exitCode,2);});
test('rejects cold-storage binding mismatch',()=>assert.equal(recall.verify(make({coldStorageHash:'e'.repeat(64)}),options).exitCode,2));
test('returns hold for a valid signed hold proof',()=>assert.equal(recall.verify(make({decision:'hold'}),options).exitCode,1));
test('CLI exits 0 for valid proof and 2 for invalid proof',()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'archive-recall-'));try{const pf=path.join(d,'proof.json'),ix=path.join(d,'index.json'),pk=path.join(d,'recall.pem'),skf=path.join(d,'storage.pem');fs.writeFileSync(pf,JSON.stringify(make()));fs.writeFileSync(ix,JSON.stringify(index));fs.writeFileSync(pk,rk.publicKey.export({type:'spki',format:'pem'}));fs.writeFileSync(skf,sk.publicKey.export({type:'spki',format:'pem'}));const c=path.join(__dirname,'recall.cjs'),run=()=>spawnSync(process.execPath,[c,pf,ix,pk,skf],{encoding:'utf8'});assert.equal(run().status,0);fs.writeFileSync(pf,'{invalid');assert.equal(run().status,2);}finally{fs.rmSync(d,{recursive:true,force:true});}});
