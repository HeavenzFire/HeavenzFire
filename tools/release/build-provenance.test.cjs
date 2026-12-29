'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const v = require('../../src/core/build-provenance.js');
const {main} = require('./build-provenance.cjs');
const context = {repository:'HeavenzFire/HeavenzFire',ref:'refs/heads/main',commitSha:'a'.repeat(40),workflow:'release.yml',runId:12345,runAttempt:1};
const timestamp = '2026-12-29T12:00:00.000Z';
test('builds and verifies provenance with a real Ed25519 key and exact artifact bytes',()=>{
  const pair=crypto.generateKeyPairSync('ed25519'), bytes=Buffer.from('real artifact bytes');
  const record=v.build({context,artifactBytes:bytes,timestamp},pair.privateKey);
  assert.equal(v.verify(record,{context,artifactBytes:bytes,publicKey:pair.publicKey}).exitCode,0);
  assert.equal(v.verify(record,{context,artifactBytes:Buffer.from('substituted'),publicKey:pair.publicKey}).reason,'provenance_source_mismatch');
});
test('rejects signature, context, key and artifact substitution',()=>{
  const pair=crypto.generateKeyPairSync('ed25519'), bytes=Buffer.from('release archive');
  const record=v.build({context,artifactBytes:bytes,timestamp},pair.privateKey);
  assert.equal(v.verify({...record,signature:'A'.repeat(88)},{context,artifactBytes:bytes,publicKey:pair.publicKey}).exitCode,2);
  assert.equal(v.verify(record,{context:{...context,runAttempt:2},artifactBytes:bytes,publicKey:pair.publicKey}).exitCode,1);
  assert.equal(v.verify(record,{context,artifactBytes:bytes,publicKey:crypto.generateKeyPairSync('ed25519').publicKey}).exitCode,2);
  assert.equal(v.verify({},{}).exitCode,1);
});
test('canonical encoding is stable and rejects unsafe structures',()=>{
  assert.equal(v.canonical({b:2,a:1}),v.canonical({a:1,b:2}));
  const cycle={}; cycle.self=cycle;
  assert.throws(()=>v.canonical(cycle),/canonical_value_invalid/);
  assert.throws(()=>v.canonical({n:Infinity}),/canonical_number_invalid/);
});
test('CLI build is create-only and verify returns the documented exit code',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-build-prov-')); t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const pair=crypto.generateKeyPairSync('ed25519'), ctx=path.join(dir,'context.json'), artifact=path.join(dir,'artifact.bin'), priv=path.join(dir,'private.pem'), pub=path.join(dir,'public.pem'), record=path.join(dir,'record.json');
  fs.writeFileSync(ctx,JSON.stringify(context)); fs.writeFileSync(artifact,'cli artifact');
  fs.writeFileSync(priv,pair.privateKey.export({type:'pkcs8',format:'pem'})); fs.writeFileSync(pub,pair.publicKey.export({type:'spki',format:'pem'}));
  assert.equal(main(['build',ctx,artifact,priv,record,timestamp]),0);
  assert.equal(main(['verify',record,ctx,artifact,pub]),0);
  assert.equal(main(['build',ctx,artifact,priv,record,timestamp]),2);
  fs.appendFileSync(artifact,'tamper');
  assert.equal(main(['verify',record,ctx,artifact,pub]),1);
});
