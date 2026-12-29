'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ledger=require('../../src/core/deployment-consumption-ledger.js'),{main}=require('./deployment-consumption-ledger.cjs');
function fixture(){const pair=crypto.generateKeyPairSync('ed25519'),input={repository:'HeavenzFire/HeavenzFire',timestamp:1800000000000,
  events:[{permitId:'permit-001',deploymentId:'prod-001',consumedAt:1799999990000},{permitId:'permit-002',deploymentId:'prod-002',consumedAt:1799999995000}]};
  return {pair,input,record:ledger.build(input,pair.privateKey)};}
test('builds canonical SHA-256 hash chain with real Ed25519 signatures',()=>{const f=fixture();
  assert.equal(ledger.sha256({b:2,a:1}),ledger.sha256({a:1,b:2}));
  assert.equal(ledger.verify(f.record,{publicKey:f.pair.publicKey,expectedRepository:f.input.repository,now:1800000000000}).exitCode,0);
  assert.equal(f.record.entries[1].previousHash,f.record.entries[0].entryHash);});
test('rejects duplicate permit consumption and tampered chain entries',()=>{const f=fixture();
  assert.throws(()=>ledger.build({...f.input,events:[...f.input.events,f.input.events[0]]},f.pair.privateKey),/event_invalid/);
  const altered=structuredClone(f.record);altered.entries[0].deploymentId='other';
  assert.equal(ledger.verify(altered,{publicKey:f.pair.publicKey,expectedRepository:f.input.repository}).exitCode,2);
  assert.equal(ledger.verify(f.record,{publicKey:crypto.generateKeyPairSync('ed25519').publicKey,expectedRepository:f.input.repository}).exitCode,2);});
test('holds repository mismatch and future-dated consumption',()=>{const f=fixture();
  assert.equal(ledger.verify(f.record,{publicKey:f.pair.publicKey,expectedRepository:'other/repo'}).exitCode,1);
  assert.equal(ledger.verify(f.record,{publicKey:f.pair.publicKey,expectedRepository:f.input.repository,now:1799999980000}).exitCode,1);});
test('CLI builds create-only and verifies real key files with exit codes 0/1/2',t=>{const f=fixture(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-consumption-ledger-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const input=path.join(dir,'input.json'),priv=path.join(dir,'private.pem'),pub=path.join(dir,'public.pem'),out=path.join(dir,'ledger.json'),expected=path.join(dir,'expected.json');
  fs.writeFileSync(input,JSON.stringify(f.input));fs.writeFileSync(priv,f.pair.privateKey.export({type:'pkcs8',format:'pem'}));
  fs.writeFileSync(pub,f.pair.publicKey.export({type:'spki',format:'pem'}));fs.writeFileSync(expected,JSON.stringify({repository:f.input.repository,now:1800000000000}));
  assert.equal(main(['build',input,priv,out]),0);assert.equal(main(['verify',out,pub,expected]),0);
  fs.writeFileSync(expected,JSON.stringify({repository:'other/repo'}));assert.equal(main(['verify',out,pub,expected]),1);
  assert.equal(main(['verify',out,pub]),2);assert.equal(main(['build',input,priv,out]),2);});
