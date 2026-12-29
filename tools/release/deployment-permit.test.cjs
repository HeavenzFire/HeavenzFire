'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const permits = require('../../src/core/deployment-permit.js');
const {main} = require('./deployment-permit.cjs');
const NOW = 1800000000000;
function fixture() {
  const pair = crypto.generateKeyPairSync('ed25519');
  const request = {repository:'HeavenzFire/HeavenzFire',releaseSha256:'a'.repeat(64),environment:'production',
    deploymentId:'deploy-2026-12-29-001',issuedAt:NOW,expiresAt:NOW+60000};
  return {pair,request,permit:permits.build(request,pair.privateKey)};
}
test('accepts a real Ed25519 permit bound to exact release and environment',()=>{
  const f=fixture();
  const result=permits.verify(f.permit,{expected:f.request,publicKey:f.pair.publicKey,now:NOW+1});
  assert.equal(result.exitCode,0);
  assert.equal(result.decision,'accept');
});
test('holds on target mismatch, expiry, future issue time, and replay',()=>{
  const f=fixture(), base={expected:f.request,publicKey:f.pair.publicKey,now:NOW+1};
  assert.equal(permits.verify(f.permit,{...base,expected:{...f.request,environment:'staging'}}).exitCode,1);
  assert.equal(permits.verify(f.permit,{...base,now:NOW+60000}).reason,'deployment_permit_expired');
  assert.equal(permits.verify(f.permit,{...base,now:NOW-1}).reason,'deployment_permit_not_yet_valid');
  assert.equal(permits.verify(f.permit,{...base,consumedPermitIds:[f.permit.permitId]}).reason,'deployment_permit_replayed');
});
test('rejects tampered signatures and invalid lifetimes',()=>{
  const f=fixture(), tampered={...f.permit,environment:'staging'};
  assert.equal(permits.verify(tampered,{expected:f.request,publicKey:f.pair.publicKey,now:NOW+1}).exitCode,2);
  assert.throws(()=>permits.build({...f.request,expiresAt:NOW+permits.MAX_TTL+1},f.pair.privateKey),/lifetime/);
});
test('CLI builds and verifies with real key files and returns 0/1/2',t=>{
  const f=fixture(), dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-deploy-permit-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const request=path.join(dir,'request.json'), priv=path.join(dir,'private.pem'), pub=path.join(dir,'public.pem');
  const permit=path.join(dir,'permit.json'), expected=path.join(dir,'expected.json');
  fs.writeFileSync(request,JSON.stringify(f.request));
  fs.writeFileSync(priv,f.pair.privateKey.export({type:'pkcs8',format:'pem'}));
  fs.writeFileSync(pub,f.pair.publicKey.export({type:'spki',format:'pem'}));
  fs.writeFileSync(expected,JSON.stringify({...f.request,now:NOW+1}));
  assert.equal(main(['build',request,priv,permit]),0);
  assert.equal(main(['verify',permit,pub,expected]),0);
  fs.writeFileSync(expected,JSON.stringify({...f.request,now:NOW+1,consumedPermitIds:[JSON.parse(fs.readFileSync(permit)).permitId]}));
  assert.equal(main(['verify',permit,pub,expected]),1);
  assert.equal(main(['verify',permit,pub]),2);
});
