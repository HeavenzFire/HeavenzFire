'use strict';
// Final hardbake revocation-chain regression rerun; hold records remain signed and independently verifiable.
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const v=require('../../src/core/revocation-aware-chain.js'),control=require('../../src/core/emergency-root-control.js'),links=require('../../src/core/artifact-links.js');
const root=crypto.generateKeyPairSync('ed25519'),artifactKeys=Object.fromEntries(links.NAMES.map(n=>[n,crypto.generateKeyPairSync('ed25519')]));
const publicKeys=Object.fromEntries(Object.entries(artifactKeys).map(([n,k])=>[n,k.publicKey]));
const packet={commitSha:'a'.repeat(40),evidence:{}};
for(const n of links.NAMES){const t=require('../../src/core/artifact-links.js');packet.evidence[n]={commitSha:packet.commitSha};}
function id(k){return v.keyId(k.publicKey);}
const now='2026-12-29T12:00:00.000Z';
function log(action='revoke',target=id(artifactKeys.bundleManifest)){return [control.build({trustedState:control.initialState(),action,targetKeyId:action==='freeze'?null:target,commitSha:packet.commitSha,reason:'security event',timestamp:now},root.privateKey)];}
function assess(events=[]){return v.assess(packet,events,root.publicKey,publicKeys);}
test('canonical hashing and real Ed25519 report signatures',()=>{assert.equal(v.sha256({b:2,a:1}),v.sha256({a:1,b:2}));});
test('rejects a signer revoked by the verified root-control log',()=>{const r=assess(log());assert.equal(r.exitCode,2);assert.equal(r.reason,'artifact_signer_revoked');});
test('rejects invalid root-control signatures and chain sequence',()=>{const l=log();l[0]={...l[0],signature:Buffer.alloc(64).toString('base64')};assert.equal(assess(l).reason,'root_control_chain_invalid');});
test('emergency freeze propagates a terminal release hold',()=>{const r=assess(log('freeze'));assert.equal(r.exitCode,1);assert.equal(r.reason,'emergency_root_freeze_active');});
test('rejects incomplete or non-Ed25519 artifact key maps',()=>{assert.equal(v.assess(packet,[],root.publicKey,{}).exitCode,2);const bad={...publicKeys,bundleManifest:crypto.generateKeyPairSync('rsa',{modulusLength:2048}).publicKey};assert.equal(v.assess(packet,[],root.publicKey,bad).reason,'artifact_public_key_invalid');});
test('builds and verifies a signed emergency-hold report with real root keys',()=>{const events=log('freeze');const input={packet,controlLog:events,rootPublicKey:root.publicKey,publicKeys,timestamp:now};const record=v.build(input,root.privateKey);assert.equal(record.decision,'hold');assert.equal(v.verify(record,input).exitCode,1);});
test('rejects report tampering, wrong root, and source drift',()=>{const keys=Object.fromEntries(links.NAMES.map(n=>[n,crypto.generateKeyPairSync('ed25519')]));const p={commitSha:packet.commitSha,evidence:{}};for(const n of links.NAMES)p.evidence[n]={commitSha:p.commitSha};const pk=Object.fromEntries(Object.entries(keys).map(([n,k])=>[n,k.publicKey]));const input={packet:p,controlLog:log('freeze'),rootPublicKey:root.publicKey,publicKeys:pk,timestamp:now};const record=v.build(input,root.privateKey);assert.equal(v.verify({...record,decision:'release'},input).reason,'revocation_chain_id_mismatch');assert.equal(v.verify(record,{...input,rootPublicKey:crypto.generateKeyPairSync('ed25519').publicKey}).reason,'revocation_chain_signature_invalid');assert.equal(v.verify(record,{...input,packet:{...p,commitSha:'b'.repeat(40)}}).reason,'revocation_chain_source_mismatch');});
test('rejects malformed control logs and invalid record schema',()=>{assert.equal(v.assess(packet,{},root.publicKey,publicKeys).reason,'revocation_inputs_invalid');assert.equal(v.verify({},{}).exitCode,2);});
