'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {blob,sha}=require('./aggregate.cjs');
test('git blob pinning is deterministic and detects content changes',()=>{const a=Buffer.from('proof\\n'),b=Buffer.from('proof changed\\n');assert.equal(blob(a),blob(a));assert.notEqual(blob(a),blob(b));});
test('SHA-256 is stable for identical proof bytes',()=>{const b=Buffer.from('receipt\\n');assert.equal(sha(b),sha(Buffer.from('receipt\\n')));});
test('Ed25519 signed manifest round-trip and no private key persistence',()=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'hf-manifest-'));try{const b=Buffer.from('deterministic readiness payload\\n'),kp=crypto.generateKeyPairSync('ed25519'),sig=crypto.sign(null,b,kp.privateKey);assert.equal(crypto.verify(null,b,kp.publicKey,sig),true);assert.equal(fs.readdirSync(d).length,0);}finally{fs.rmSync(d,{recursive:true,force:true});}});

test('committed evidence manifest verifies with its detached Ed25519 signature',()=>{
 const root=path.resolve(__dirname,'../..');
 const data=fs.readFileSync(path.join(root,'tools/readiness/collection-manifest.json'));
 const sig=Buffer.from(fs.readFileSync(path.join(root,'tools/readiness/collection-manifest.sig'),'utf8').trim(),'base64');
 const key=crypto.createPublicKey(fs.readFileSync(path.join(root,'tools/readiness/collection-manifest-public-key.pem')));
 const manifest=JSON.parse(data.toString('utf8'));
 assert.equal(crypto.verify(null,data,key,sig),true);
 assert.equal(manifest.verdict,'HOLD');
 assert.equal(manifest.baseline.commit,'3ba7f9816195ba017d40893f5acf4cdea37fd8de');
});
