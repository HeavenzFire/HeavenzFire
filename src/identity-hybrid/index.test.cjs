'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {IdentityKeyring}=require('../identity/index.cjs');
const {didKeyFromEd25519,resolveDidKey,ChallengeStore,verifyWebAuthnAssertion,createHybridSigner,exportPortableMemory,importPortableMemory,createKeyringMemorySigner,createKeyringMemoryVerifier}=require('./index.cjs');
test('did:key round trips an Ed25519 public key without private material',()=>{
 const pair=crypto.generateKeyPairSync('ed25519'),pub=pair.publicKey.export({type:'spki',format:'pem'}).toString();
 const did=didKeyFromEd25519(pub),resolved=resolveDidKey(did);
 assert.match(did,/^did:key:z/); assert.equal(crypto.createPublicKey(resolved.publicKeyPem).export({type:'spki',format:'der'}).toString('hex'),pair.publicKey.export({type:'spki',format:'der'}).toString('hex'));
});
test('passkey assertion verifies RP, origin, UV, signature, monotonic counter and one-time challenge',()=>{
 let now=10000; const store=new ChallengeStore({now:()=>now}),challenge=Buffer.alloc(32,7).toString('base64url');store.issue(challenge);
 const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),pub=pair.publicKey.export({type:'spki',format:'pem'}).toString();
 const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin:'https://login.example.test',crossOrigin:false}));
 const auth=Buffer.alloc(37);crypto.createHash('sha256').update('login.example.test').digest().copy(auth,0);auth[32]=5;auth.writeUInt32BE(2,33);
 const signed=Buffer.concat([auth,crypto.createHash('sha256').update(client).digest()]);
 const signature=crypto.sign('sha256',signed,pair.privateKey).toString('base64url');
 const state={challengeStore:store,expectedOrigin:'https://login.example.test',expectedRpId:'login.example.test',credential:{publicKeyPem:pub,signCount:1}};
 const input={clientDataJSON:client.toString('base64url'),authenticatorData:auth.toString('base64url'),signature};
 assert.equal(verifyWebAuthnAssertion(input,state).ok,true);assert.equal(state.credential.signCount,2);
 assert.equal(verifyWebAuthnAssertion(input,state).reason,'webauthn_counter_replay');
});
test('hybrid signatures require both classical and PQ provider approvals',async()=>{
 const c={algorithm:'Ed25519',sign:async b=>crypto.createHash('sha256').update(b).digest(),verify:async(b,s)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(b).digest(),s)};
 const p={algorithm:'ML-DSA-65',sign:async b=>crypto.createHash('sha512').update(b).digest(),verify:async(b,s)=>crypto.timingSafeEqual(crypto.createHash('sha512').update(b).digest(),s)};
 const h=createHybridSigner({classical:c,postQuantum:p}),sig=await h.sign(Buffer.from('test'));
 assert.equal(await h.verify(Buffer.from('test'),sig),true);p.verify=async()=>false;assert.equal(await h.verify(Buffer.from('test'),sig),false);
 assert.throws(()=>createHybridSigner({classical:c,postQuantum:{...p,algorithm:'Ed25519'}}),/provider_contract/);
});
test('portable memory export signs encrypted records and imports only with identity verification',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-w6-10-')),file=path.join(dir,'identity.keyring.json');
 const ring=IdentityKeyring.create(file,'correct horse battery staple',{identityId:'zach-local'});
 const signer=createKeyringMemorySigner(ring),verifier=createKeyringMemoryVerifier(ring.publicManifest());
 const bundle=await exportPortableMemory({identityId:'zach-local',records:[{id:'r1',value:'offline note'}],signer,passphrase:'a sufficiently long portable secret'});
 ring.close();
 const payload=await importPortableMemory(bundle,{passphrase:'a sufficiently long portable secret',verifier});
 assert.equal(payload.records[0].value,'offline note');
 await assert.rejects(()=>importPortableMemory(bundle,{passphrase:'incorrect sufficiently long secret',verifier}));
 const tampered={...bundle,ciphertext:Buffer.from('tampered').toString('base64url')}; await assert.rejects(()=>importPortableMemory(tampered,{passphrase:'a sufficiently long portable secret',verifier}),/signature_invalid/);
 assert.equal(bundle.ciphertext.includes('offline note'),false); fs.rmSync(dir,{recursive:true,force:true});
});
