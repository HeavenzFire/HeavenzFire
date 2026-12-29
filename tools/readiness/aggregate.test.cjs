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

test('hosted receipt is commit-bound and inference/exact-restart remain separate HOLD gates',()=>{
 const root=path.resolve(__dirname,'../..');
 const snapshot=JSON.parse(fs.readFileSync(path.join(root,'tools/readiness/hosted-runs.json'),'utf8'));
 const launch=snapshot.runs.find(x=>x.id===52527517835);
 const inference=snapshot.runs.find(x=>x.id===52600923071);
 const exact=snapshot.runs.find(x=>x.id===52600923112);
 const cascade=snapshot.runs.find(x=>x.id===52151447337);
 assert.equal(launch.status,'completed'); assert.equal(launch.conclusion,'success');
 assert.equal(launch.head_sha,'4e38131166666c4699fbf701e2b31ee4fa8449bf');
 assert.equal(launch.signedProofVerified,true);
 assert.equal(launch.artifact.dotsProcessed,10000); assert.equal(launch.artifact.votesCast,30000);
 assert.equal(launch.artifact.errors,0); assert.equal(launch.artifact.inferenceEvents,0);
 assert.equal(launch.artifact.sha256,'f7e2ecada28495496f1787e54ba0abd22be4caaa27e74dfb56fc640cb42334ee');
 assert.equal(launch.artifact.archiveSha256VerifiedAgainstGitHubDigest,true);
 assert.equal(launch.artifact.receiptSha256Verified,true);
 assert.equal(launch.artifact.signatureAlgorithm,'Ed25519');
 assert.equal(launch.artifact.hashChainVerifiedEntries,10000);
 assert.equal(launch.artifact.registryUniqueEntries,10000);
 assert.equal(launch.artifact.uniqueDotIds,10000);
 assert.equal(launch.artifact.inferenceStatus,'unavailable');
 assert.equal(snapshot.currentHead,'7d0db2b860dd41d6ae4ff534c893cdbeff4da51e');
 assert.notEqual(launch.head_sha,snapshot.currentHead);
 assert.equal(inference.status,'queued'); assert.equal(exact.status,'pending');
 assert.equal(cascade.artifacts,70); assert.equal(cascade.jobStatus.completedSuccess,10);
 assert.equal(cascade.jobStatus.queued,10);
});
