'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const releaseSet = require('../../src/core/signed-release-set.js');
const {main} = require('./signed-release-set.cjs');
const timestamp = '2026-12-29T12:00:00.000Z';
function fixture() {
  const pair = crypto.generateKeyPairSync('ed25519');
  const bytes = {'bin/app.zip':Buffer.from('actual release archive'),'checksums.txt':Buffer.from('sha256 inventory')};
  const artifacts = Object.entries(bytes).map(([name,bytes])=>({name,bytes}));
  const manifest = releaseSet.build({artifacts,timestamp},pair.privateKey);
  return {pair,bytes,manifest};
}
test('builds and verifies a sorted multi-artifact manifest with a real Ed25519 key',()=>{
  const f=fixture();
  assert.deepEqual(f.manifest.artifacts.map(x=>x.name),['bin/app.zip','checksums.txt']);
  assert.equal(releaseSet.verify(f.manifest,{artifactBytesByName:f.bytes,publicKey:f.pair.publicKey}).exitCode,0);
});
test('rejects substituted, missing, reordered, and duplicate artifacts',()=>{
  const f=fixture();
  assert.equal(releaseSet.verify(f.manifest,{artifactBytesByName:{...f.bytes,'bin/app.zip':Buffer.from('changed')},publicKey:f.pair.publicKey}).exitCode,1);
  assert.equal(releaseSet.verify(f.manifest,{artifactBytesByName:{'bin/app.zip':f.bytes['bin/app.zip']},publicKey:f.pair.publicKey}).reason,'release_artifact_missing:checksums.txt');
  assert.equal(releaseSet.verify({...f.manifest,artifacts:[...f.manifest.artifacts].reverse()},{artifactBytesByName:f.bytes,publicKey:f.pair.publicKey}).exitCode,2);
  assert.throws(()=>releaseSet.build({artifacts:[...Object.entries(f.bytes).map(([name,bytes])=>({name,bytes})),{name:'bin/app.zip',bytes:Buffer.from('dup')}]},f.pair.privateKey),/release_artifact_invalid/);
});
test('rejects signature/key substitution and malformed names',()=>{
  const f=fixture();
  assert.equal(releaseSet.verify(f.manifest,{artifactBytesByName:f.bytes,publicKey:crypto.generateKeyPairSync('ed25519').publicKey}).exitCode,2);
  assert.equal(releaseSet.verify({...f.manifest,signature:'A'.repeat(88)},{artifactBytesByName:f.bytes,publicKey:f.pair.publicKey}).exitCode,2);
  assert.equal(releaseSet.validName('../escape'),false);
  assert.equal(releaseSet.validName('/absolute'),false);
});
test('CLI builds create-only and verifies actual files with exit codes 0/1/2',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-release-set-')); t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const f=fixture(), root=path.join(dir,'artifacts'); fs.mkdirSync(path.join(root,'bin'),{recursive:true});
  fs.writeFileSync(path.join(root,'bin/app.zip'),f.bytes['bin/app.zip']); fs.writeFileSync(path.join(root,'checksums.txt'),f.bytes['checksums.txt']);
  const input=path.join(dir,'inputs.json'), priv=path.join(dir,'private.pem'), pub=path.join(dir,'public.pem'), manifest=path.join(dir,'manifest.json');
  fs.writeFileSync(input,JSON.stringify([{name:'bin/app.zip',path:path.join(root,'bin/app.zip')},{name:'checksums.txt',path:path.join(root,'checksums.txt')}]));
  fs.writeFileSync(priv,f.pair.privateKey.export({type:'pkcs8',format:'pem'})); fs.writeFileSync(pub,f.pair.publicKey.export({type:'spki',format:'pem'}));
  assert.equal(main(['build',input,priv,manifest,timestamp]),0);
  assert.equal(main(['verify',manifest,pub,root]),0);
  assert.equal(main(['build',input,priv,manifest,timestamp]),2);
  fs.appendFileSync(path.join(root,'checksums.txt'),'tamper');
  assert.equal(main(['verify',manifest,pub,root]),1);
  assert.equal(main(['verify',manifest,pub]),2);
});
