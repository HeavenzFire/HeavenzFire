'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {VERSION,canonicalPayload,build,verify}=require('../../src/core/bundle-manifest.js');
const keys=crypto.generateKeyPairSync('ed25519');
const base={commitSha:'a'.repeat(40),sealHash:'b'.repeat(64),parentHash:'c'.repeat(64),seq:1,decision:'ok',timestamp:'2026-12-29T11:29:00.000Z'};
const signed=(overrides={})=>build({...base,...overrides},keys.privateKey);
const options={publicKey:keys.publicKey};

test('builds and verifies canonical BundleManifest v1',()=>{
 const manifest=signed(); assert.equal(VERSION,'BundleManifest v1');
 assert.match(manifest.manifestId,/^[a-f0-9]{64}$/);
 assert.match(canonicalPayload(manifest).toString('utf8'),/^\\{"version":"BundleManifest v1"/);
 const result=verify(manifest,options); assert.equal(result.decision,'ok'); assert.equal(result.exitCode,0);
 assert.equal(result.seq,1); assert.equal(result.parentHash,base.parentHash); assert.equal(result.sealHash,base.sealHash);
});
test('accepts a signed manifest with a positive sequence and parent hash',()=>{assert.equal(verify(signed({seq:9}),options).exitCode,0);});
test('holds a correctly signed hold manifest',()=>{const result=verify(signed({decision:'hold'}),options);assert.equal(result.decision,'hold');assert.equal(result.exitCode,1);});
test('rejects invalid sequence, missing parent, malformed hashes, commit, decision, and timestamp',()=>{
 for(const overrides of [{seq:0},{seq:-1},{seq:1.5},{seq:Number.MAX_SAFE_INTEGER+1},{parentHash:''},{parentHash:'bad'},{sealHash:''},{sealHash:'bad'},{commitSha:'bad'},{decision:'unknown'},{timestamp:'not-a-date'}])
  assert.throws(()=>signed(overrides),/bundle_manifest_metadata_invalid/);
});
test('rejects tampering, bad signatures, wrong keys, extra fields, and invalid schema',()=>{
 const changed=signed();changed.seq=2;assert.equal(verify(changed,options).exitCode,2);
 const bad=signed();bad.signature='bad';assert.equal(verify(bad,options).exitCode,2);
 const wrong=crypto.generateKeyPairSync('ed25519');assert.equal(verify(signed(),{publicKey:wrong.publicKey}).exitCode,2);
 assert.equal(verify({...signed(),extra:true},options).exitCode,2);assert.equal(verify(null,options).exitCode,2);
});
test('rejects identity mismatch and non-Ed25519 signing keys',()=>{
 const manifest=signed();manifest.manifestId='f'.repeat(64);assert.equal(verify(manifest,options).reason,'bundle_manifest_hash_mismatch');
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>build(base,rsa.privateKey),/private_key_must_be_ed25519/);
});
test('CLI exits 0 for ok, 1 for hold, and 2 for invalid signature or input',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bundle-manifest-'));
 try {
  const input=path.join(dir,'manifest.json'),key=path.join(dir,'public.pem');
  fs.writeFileSync(key,keys.publicKey.export({type:'spki',format:'pem'}));
  const cli=path.resolve(__dirname,'manifest.cjs');
  const run=value=>{fs.writeFileSync(input,JSON.stringify(value));return require('node:child_process').spawnSync(process.execPath,[cli,input,key],{encoding:'utf8'});};
  assert.equal(run(signed()).status,0);assert.equal(run(signed({decision:'hold'})).status,1);
  const invalid=signed();invalid.signature='bad';assert.equal(run(invalid).status,2);
  fs.writeFileSync(input,'{invalid');assert.equal(require('node:child_process').spawnSync(process.execPath,[cli,input,key],{encoding:'utf8'}).status,2);
 } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
