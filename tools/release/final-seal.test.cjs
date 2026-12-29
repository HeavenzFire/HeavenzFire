'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {VERSION,canonical,canonicalPayload,build,verify}=require('../../src/core/final-seal.js');
const keys=crypto.generateKeyPairSync('ed25519');
const base={commitSha:'a'.repeat(40),proofHash:'b'.repeat(64),bundleHash:'c'.repeat(64),decision:'seal',timestamp:'2026-12-29T11:55:00.000Z'};
const signed=(overrides={})=>build({...base,...overrides},keys.privateKey);
const options={publicKey:keys.publicKey};
test('builds and verifies canonical FinalAirgapSeal v1 with real Ed25519',()=>{
 const seal=signed();assert.equal(VERSION,'FinalAirgapSeal v1');assert.match(seal.sealId,/^[a-f0-9]{64}$/);
 assert.ok(canonicalPayload(seal).toString('utf8').startsWith('{"version":"FinalAirgapSeal v1"'));
 const result=verify(seal,options);assert.equal(result.decision,'seal');assert.equal(result.exitCode,0);
 assert.equal(result.proofHash,base.proofHash);assert.equal(result.bundleHash,base.bundleHash);
 assert.equal(crypto.verify(null,canonicalPayload(seal),keys.publicKey,Buffer.from(seal.signature,'base64')),true);
});
test('returns hold only for a validly signed hold seal',()=>{const result=verify(signed({decision:'hold'}),options);assert.equal(result.decision,'hold');assert.equal(result.exitCode,1);});
test('rejects missing and malformed commit, proof hash, bundle hash, decision, and timestamp',()=>{
 for(const overrides of [{commitSha:''},{commitSha:'bad'},{proofHash:''},{proofHash:'bad'},{bundleHash:''},{bundleHash:'bad'},{decision:'unknown'},{timestamp:'not-a-date'}])assert.throws(()=>signed(overrides),/final_airgap_seal_metadata_invalid/);
});
test('rejects absent hashes, absent signature, and absent public key on verification',()=>{
 const noProof=signed();delete noProof.proofHash;assert.equal(verify(noProof,options).exitCode,2);
 const noBundle=signed();delete noBundle.bundleHash;assert.equal(verify(noBundle,options).exitCode,2);
 const noSignature=signed();delete noSignature.signature;assert.equal(verify(noSignature,options).exitCode,2);
 assert.equal(verify(signed()).exitCode,2);
});
test('rejects tampering, wrong keys, extra fields, and malformed schema',()=>{
 const changed=signed();changed.bundleHash='d'.repeat(64);assert.equal(verify(changed,options).exitCode,2);
 const wrong=crypto.generateKeyPairSync('ed25519');assert.equal(verify(signed(),{publicKey:wrong.publicKey}).exitCode,2);
 assert.equal(verify({...signed(),extra:true},options).exitCode,2);assert.equal(verify(null,options).exitCode,2);
 const malformed=signed();malformed.signature='not-base64';assert.equal(verify(malformed,options).exitCode,2);
});
test('rejects seal identity mismatch and non-Ed25519 signing keys',()=>{
 const seal=signed();seal.sealId='f'.repeat(64);assert.equal(verify(seal,options).reason,'final_airgap_seal_id_mismatch');
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>build(base,rsa.privateKey),/private_key_must_be_ed25519/);
});
test('canonical hashing is independent of object key order',()=>{assert.equal(canonical({z:1,a:{y:2,x:3}}),canonical({a:{x:3,y:2},z:1}));});
test('CLI exits 0 for seal, 1 for hold, and 2 for invalid signature or input',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'final-airgap-seal-'));
 try{
  const input=path.join(dir,'seal.json'),key=path.join(dir,'public.pem');
  fs.writeFileSync(key,keys.publicKey.export({type:'spki',format:'pem'}));
  const cli=path.resolve(__dirname,'final-seal.cjs');
  const run=value=>{fs.writeFileSync(input,JSON.stringify(value));return spawnSync(process.execPath,[cli,input,key],{encoding:'utf8'});};
  assert.equal(run(signed()).status,0);assert.equal(run(signed({decision:'hold'})).status,1);
  const invalid=signed();invalid.signature='bad';assert.equal(run(invalid).status,2);
  fs.writeFileSync(input,'{invalid');assert.equal(spawnSync(process.execPath,[cli,input,key],{encoding:'utf8'}).status,2);
  assert.equal(spawnSync(process.execPath,[cli,input],{encoding:'utf8',env:{...process.env,FINAL_AIRGAP_SEAL_PUBLIC_KEY:''}}).status,2);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
