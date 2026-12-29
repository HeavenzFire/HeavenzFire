'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const p=require('../../src/core/build-provenance.js');
const {evaluate}=require('../../src/core/provenance-trust-policy.js');
const pair=crypto.generateKeyPairSync('ed25519');
const bytes=Buffer.from('release artifact bytes');
const context={repository:'HeavenzFire/HeavenzFire',ref:'refs/heads/main',commitSha:'b'.repeat(40),workflow:'release.yml',runId:99,runAttempt:1};
const timestamp='2026-12-29T12:00:00.000Z';
const record=p.build({context,artifactBytes:bytes,timestamp},pair.privateKey);
const policy={repository:context.repository,allowedRefs:[context.ref],allowedWorkflows:[context.workflow],trustedBuilderKeyIds:[p.keyId(pair.publicKey)],maxAgeSeconds:3600,futureSkewSeconds:60};
const run=(r=record,pol=policy,b=bytes,key=pair.publicKey,now=Date.parse(timestamp))=>evaluate({record:r,policy:pol,artifactBytes:b,publicKey:key,now});
test('accepts exact signed provenance from an explicitly trusted builder and workflow',()=>assert.equal(run().exitCode,0));
test('holds untrusted ref, workflow, repository and builder',()=>{
 assert.equal(run(record,{...policy,allowedRefs:['refs/heads/dev']}).reason,'ref_not_allowed');
 assert.equal(run(record,{...policy,allowedWorkflows:['other.yml']}).reason,'workflow_not_allowed');
 assert.equal(run(record,{...policy,repository:'Other/Repo'}).reason,'repository_not_trusted');
 assert.equal(run(record,{...policy,trustedBuilderKeyIds:['0'.repeat(64)]}).reason,'builder_key_not_trusted');
});
test('holds expired, future and substituted artifacts',()=>{
 assert.equal(run(record,policy,bytes,pair.publicKey,Date.parse(timestamp)+3601e3).reason,'provenance_expired');
 assert.equal(run(record,policy,bytes,pair.publicKey,Date.parse(timestamp)-61e3).reason,'provenance_from_future');
 assert.equal(run(record,policy,Buffer.from('tampered')).reason,'provenance_source_mismatch');
});
test('returns invalid for malformed policy, record, or key',()=>{
 assert.equal(run(record,{...policy,maxAgeSeconds:0}).exitCode,2);
 assert.equal(run({},policy).exitCode,2);
 assert.equal(run(record,policy,bytes,crypto.generateKeyPairSync('ed25519').publicKey).exitCode,2);
});
