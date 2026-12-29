'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const releaseSet = require('../../src/core/signed-release-set.js');
const closure = require('../../src/core/release-root-closure.js');
const {main} = require('./release-root-closure.cjs');
const timestamp = '2026-12-29T12:00:00.000Z';
function fixture() {
  const pair = crypto.generateKeyPairSync('ed25519');
  const bytes = {'bin/app.zip':Buffer.from('actual archive'),'checksums.txt':Buffer.from('actual checksums')};
  const artifacts = Object.entries(bytes).map(([name,bytes])=>({name,bytes}));
  return {pair,bytes,manifest:releaseSet.build({artifacts,timestamp},pair.privateKey)};
}
function rootFixture(t, f) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'hf-root-closure-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'bin'));
  fs.writeFileSync(path.join(root,'bin/app.zip'),f.bytes['bin/app.zip']);
  fs.writeFileSync(path.join(root,'checksums.txt'),f.bytes['checksums.txt']);
  return root;
}
test('accepts exact closed artifact inventory using real Ed25519 verification',()=>{
  const f=fixture(), root=fs.mkdtempSync(path.join(os.tmpdir(),'hf-root-closure-'));
  try {
    fs.mkdirSync(path.join(root,'bin'));
    fs.writeFileSync(path.join(root,'bin/app.zip'),f.bytes['bin/app.zip']);
    fs.writeFileSync(path.join(root,'checksums.txt'),f.bytes['checksums.txt']);
    const result=closure.verifyRootClosure(f.manifest,{artifactRoot:root,publicKey:f.pair.publicKey});
    assert.equal(result.exitCode,0);
    assert.equal(result.fileCount,2);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
test('holds on unlisted files and missing artifacts',t=>{
  const f=fixture(), root=rootFixture(t,f);
  fs.writeFileSync(path.join(root,'extra.txt'),'not signed');
  assert.match(closure.verifyRootClosure(f.manifest,{artifactRoot:root,publicKey:f.pair.publicKey}).reason,/release_root_unlisted/);
  fs.rmSync(path.join(root,'extra.txt'));
  fs.rmSync(path.join(root,'checksums.txt'));
  assert.equal(closure.verifyRootClosure(f.manifest,{artifactRoot:root,publicKey:f.pair.publicKey}).exitCode,1);
});
test('rejects symlinks and special filesystem entries',t=>{
  const f=fixture(), root=rootFixture(t,f), target=path.join(root,'outside');
  fs.writeFileSync(target,'outside');
  fs.unlinkSync(path.join(root,'checksums.txt'));
  fs.symlinkSync(target,path.join(root,'checksums.txt'));
  assert.equal(closure.verifyRootClosure(f.manifest,{artifactRoot:root,publicKey:f.pair.publicKey}).exitCode,2);
});
test('CLI reuses signed-release-set build and enforces closure on verify',t=>{
  const f=fixture(), root=rootFixture(t,f), dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-root-cli-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const input=path.join(dir,'inputs.json'), priv=path.join(dir,'private.pem'), pub=path.join(dir,'public.pem'), manifest=path.join(dir,'manifest.json');
  fs.writeFileSync(input,JSON.stringify([{name:'bin/app.zip',path:path.join(root,'bin/app.zip')},{name:'checksums.txt',path:path.join(root,'checksums.txt') }]));
  fs.writeFileSync(priv,f.pair.privateKey.export({type:'pkcs8',format:'pem'}));
  fs.writeFileSync(pub,f.pair.publicKey.export({type:'spki',format:'pem'}));
  assert.equal(main(['build',input,priv,manifest,timestamp]),0);
  assert.equal(main(['verify',manifest,pub,root]),0);
  fs.writeFileSync(path.join(root,'unexpected.txt'),'unsigned');
  assert.equal(main(['verify',manifest,pub,root]),1);
  assert.equal(main(['verify',manifest,pub]),2);
});
