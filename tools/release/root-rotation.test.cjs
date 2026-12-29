'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const rotation=require('../../src/core/root-rotation.js');
const keys=crypto.generateKeyPairSync('ed25519');
const oldHash='1'.repeat(64),nextHash='2'.repeat(64),commitSha='a'.repeat(40);
const trusted={sequence:4,rootHash:oldHash},timestamp='2026-12-29T12:00:00.000Z';
function build(overrides={}){return rotation.build({previousState:trusted,nextRootHash:nextHash,commitSha,timestamp,...overrides},keys.privateKey);}
test('builds and verifies signed next-root transition',()=>{
 const record=build(),out=rotation.verify(record,trusted,keys.publicKey);
 assert.equal(out.exitCode,0);assert.deepEqual(out.nextState,{sequence:5,rootHash:nextHash});
});
test('rejects missing or malformed external trust state',()=>{
 const record=build();
 assert.equal(rotation.verify(record,null,keys.publicKey).reason,'trusted_root_state_missing_or_invalid');
 assert.equal(rotation.verify(record,{sequence:4,rootHash:'bad'},keys.publicKey).exitCode,2);
});
test('rejects previous-root mismatch',()=>{
 assert.equal(rotation.verify(build(),{sequence:4,rootHash:'3'.repeat(64)},keys.publicKey).reason,'trusted_root_hash_mismatch');
});
test('rejects replay and rollback sequence numbers',()=>{
 const record=build();
 assert.equal(rotation.verify(record,{sequence:5,rootHash:nextHash},keys.publicKey).reason,'root_rotation_sequence_mismatch');
 assert.equal(rotation.verify(record,{sequence:3,rootHash:oldHash},keys.publicKey).reason,'root_rotation_sequence_mismatch');
});
test('rejects tampered metadata and signatures',()=>{
 const record=build();
 assert.equal(rotation.verify({...record,nextRootHash:'4'.repeat(64)},trusted,keys.publicKey).reason,'root_rotation_id_mismatch');
 assert.equal(rotation.verify({...record,signature:Buffer.alloc(64).toString('base64')},trusted,keys.publicKey).reason,'root_rotation_signature_invalid');
});
test('rejects non-Ed25519 signing keys',()=>{
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 assert.throws(()=>rotation.build({previousState:trusted,nextRootHash:nextHash,commitSha,timestamp},rsa.privateKey),/private_key_must_be_ed25519/);
});
test('preserves explicit hold without advancing trusted state',()=>{
 const out=rotation.verify(build({decision:'hold'}),trusted,keys.publicKey);
 assert.equal(out.exitCode,1);assert.equal(out.decision,'hold');assert.equal(Object.hasOwn(out,'nextState'),false);
});
test('rejects same-root transitions and unsafe timestamps',()=>{
 assert.throws(()=>build({nextRootHash:oldHash}),/root_rotation_metadata_invalid/);
 assert.throws(()=>build({timestamp:'yesterday'}),/root_rotation_metadata_invalid/);
});
