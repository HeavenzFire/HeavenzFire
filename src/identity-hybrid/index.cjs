'use strict';
// W6-10 identity interoperability layer. Node.js built-ins only.
const crypto = require('node:crypto');
const {verifyAttestation} = require('../identity/index.cjs');
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = value => crypto.createHash('sha256').update(value).digest();
function base58Encode(input) {
  const bytes = Buffer.from(input); let n = BigInt('0x' + (bytes.toString('hex') || '0'));
  let out = '';
  while (n > 0n) { const r = Number(n % 58n); out = BASE58[r] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = '1' + out; }
  return out || '1';
}
function base58Decode(text) {
  if (typeof text !== 'string' || !text.length) throw new TypeError('base58_input_invalid');
  let n = 0n;
  for (const c of text) { const i = BASE58.indexOf(c); if (i < 0) throw new TypeError('base58_character_invalid'); n = n * 58n + BigInt(i); }
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0; while (zeros < text.length && text[zeros] === '1') zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}
function didKeyFromEd25519(publicKeyPem) {
  const der = crypto.createPublicKey(publicKeyPem).export({type:'spki',format:'der'});
  if (crypto.createPublicKey(publicKeyPem).asymmetricKeyType !== 'ed25519' || der.length < 32) throw new TypeError('did_key_requires_ed25519');
  const raw = der.subarray(der.length - 32);
  return 'did:key:z' + base58Encode(Buffer.concat([Buffer.from([0xed,0x01]), raw]));
}
function resolveDidKey(did) {
  if (typeof did !== 'string' || !did.startsWith('did:key:z')) throw new TypeError('did_key_method_unsupported');
  const decoded = base58Decode(did.slice(9));
  if (decoded.length !== 34 || decoded[0] !== 0xed || decoded[1] !== 0x01) throw new TypeError('did_key_multicodec_unsupported');
  const prefix = Buffer.from('302a300506032b6570032100','hex');
  const key = crypto.createPublicKey({key:Buffer.concat([prefix,decoded.subarray(2)]),format:'der',type:'spki'});
  return {id:did,publicKeyPem:key.export({type:'spki',format:'pem'}).toString(),verificationMethod:did+'#'+did.slice(8)};
}
class ChallengeStore {
  constructor({maxEntries=10000, now=()=>Date.now()}={}) { this.maxEntries=maxEntries; this.now=now; this.items=new Map(); }
  issue(challenge, ttlMs=120000) {
    if (typeof challenge!=='string' || !/^[A-Za-z0-9_-]{32,256}$/.test(challenge) || !Number.isSafeInteger(ttlMs) || ttlMs<1000 || ttlMs>600000) throw new TypeError('webauthn_challenge_invalid');
    const now=this.now(); for (const [key,expiry] of this.items) if (expiry<now) this.items.delete(key);
    if (this.items.size>=this.maxEntries) throw new Error('webauthn_challenge_capacity');
    this.items.set(challenge,this.now()+ttlMs); return challenge;
  }
  consume(challenge) {
    const expiry=this.items.get(challenge); this.items.delete(challenge);
    return Number.isSafeInteger(expiry) && this.now()<=expiry;
  }
}
function verifyWebAuthnAssertion(input, state) {
  try {
    if (!input || !state || !state.challengeStore || !state.credential || typeof state.credential.publicKeyPem!=='string') return {ok:false,reason:'webauthn_configuration_invalid'};
    const clientBytes=Buffer.from(input.clientDataJSON||'', 'base64url');
    const auth=Buffer.from(input.authenticatorData||'', 'base64url');
    const signature=Buffer.from(input.signature||'', 'base64url');
    if (clientBytes.length>8192 || auth.length<37 || signature.length<32) return {ok:false,reason:'webauthn_assertion_malformed'};
    const client=JSON.parse(clientBytes.toString('utf8'));
    if (client.type!=='webauthn.get' || client.origin!==state.expectedOrigin || client.crossOrigin===true) return {ok:false,reason:'webauthn_client_data_rejected'};
    const rpHash=sha256(Buffer.from(state.expectedRpId,'utf8'));
    if (!crypto.timingSafeEqual(auth.subarray(0,32),rpHash)) return {ok:false,reason:'webauthn_rp_id_mismatch'};
    const flags=auth[32], userPresent=!!(flags&0x01), userVerified=!!(flags&0x04);
    if (!userPresent || (state.requireUserVerification!==false && !userVerified)) return {ok:false,reason:'webauthn_user_presence_or_verification_missing'};
    const counter=auth.readUInt32BE(33), previous=state.credential.signCount||0;
    if (counter!==0 && previous!==0 && counter<=previous) return {ok:false,reason:'webauthn_counter_replay'};
    const signed=Buffer.concat([auth,sha256(clientBytes)]);
    const ok=crypto.verify('sha256',signed,crypto.createPublicKey(state.credential.publicKeyPem),signature);
    if (!ok) return {ok:false,reason:'webauthn_signature_invalid'};
    if (!state.challengeStore.consume(client.challenge)) return {ok:false,reason:'webauthn_challenge_missing_expired_or_replayed'};
    state.credential.signCount=counter;
    return {ok:true,credentialId:state.credential.id||null,userVerified,signCount:counter};
  } catch { return {ok:false,reason:'webauthn_assertion_invalid'}; }
}
// A PQ provider is deliberately injected: this layer never substitutes a classical
// algorithm when ML-DSA is unavailable. Provider contract: sign(bytes)->Buffer,
// verify(bytes,signature)->boolean, algorithm exactly ML-DSA-65.
function createHybridSigner({classical,postQuantum}) {
  if (!classical || classical.algorithm!=='Ed25519' || typeof classical.sign!=='function' || typeof classical.verify!=='function' ||
      !postQuantum || postQuantum.algorithm!=='ML-DSA-65' ||
      typeof postQuantum.sign!=='function' || typeof postQuantum.verify!=='function') throw new TypeError('hybrid_signer_provider_contract_invalid');
  return {
    algorithm:'Ed25519+ML-DSA-65',
    async sign(bytes) {
      const message=Buffer.from(bytes);
      const [c,p]=await Promise.all([classical.sign(message),postQuantum.sign(message)]);
      if (!Buffer.isBuffer(c) || !Buffer.isBuffer(p) || !c.length || !p.length) throw new Error('hybrid_signature_provider_failure');
      return {algorithm:'Ed25519+ML-DSA-65',classical: c.toString('base64url'),postQuantum:p.toString('base64url')};
    },
    async verify(bytes,signature) {
      if (!signature || signature.algorithm!=='Ed25519+ML-DSA-65' || typeof signature.classical!=='string' || typeof signature.postQuantum!=='string') return false;
      const message=Buffer.from(bytes);
      const [c,p]=await Promise.all([
        classical.verify(message,Buffer.from(signature.classical,'base64url')),
        postQuantum.verify(message,Buffer.from(signature.postQuantum,'base64url'))
      ]);
      return c===true && p===true;
    }
  };
}
function portableMemorySigningBytes(bundle) { return Buffer.from(JSON.stringify({schema:bundle.schema,identityId:bundle.identityId,createdAt:bundle.createdAt,salt:bundle.salt,nonce:bundle.nonce,tag:bundle.tag,ciphertext:bundle.ciphertext,plaintextSha256:bundle.plaintextSha256})); }
function createKeyringMemorySigner(keyring) {
  if (!keyring || typeof keyring.sign!=='function') throw new TypeError('identity_keyring_signer_required');
  return {algorithm:'heavenzfire.identity-keyring.v1',sign:async bytes=>Buffer.from(JSON.stringify(keyring.sign({envelopeSha256:sha256(bytes).toString('hex')},{purpose:'portable-memory'})))};
}
function createKeyringMemoryVerifier(publicManifest) {
  if (!publicManifest || typeof publicManifest.identityId!=='string') throw new TypeError('identity_public_manifest_required');
  return {verify:async (bytes,serialized)=>{
    try { const attestation=JSON.parse(Buffer.from(serialized).toString('utf8'));
      const result=verifyAttestation(publicManifest,attestation,{expectedPurpose:'portable-memory'});
      return result.ok===true && result.payload.envelopeSha256===sha256(bytes).toString('hex');
    } catch { return false; }
  }};
}
async function exportPortableMemory({identityId,records,signer,passphrase,createdAt=Date.now()}) {
  if (typeof identityId!=='string' || !/^[A-Za-z0-9._-]{1,96}$/.test(identityId) || !Array.isArray(records) || records.length>100000 || typeof passphrase!=='string' || passphrase.length<16 || !signer || typeof signer.sign!=='function') throw new TypeError('portable_memory_export_invalid');
  const payload={schema:'heavenzfire.portable-memory.v1',identityId,createdAt,records};
  const plaintext=Buffer.from(JSON.stringify(payload));
  const salt=crypto.randomBytes(16),nonce=crypto.randomBytes(12);
  const key=crypto.scryptSync(passphrase,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  const aad=Buffer.from('heavenzfire.portable-memory.v1:'+identityId);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,nonce); cipher.setAAD(aad);
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
  const digest=sha256(plaintext);
  key.fill(0);
  const bundle={schema:payload.schema,identityId,createdAt,salt:salt.toString('base64url'),nonce:nonce.toString('base64url'),tag:cipher.getAuthTag().toString('base64url'),ciphertext:ciphertext.toString('base64url'),plaintextSha256:digest.toString('hex')};
  const signature=await signer.sign(portableMemorySigningBytes(bundle));
  if (!Buffer.isBuffer(signature) || !signature.length) throw new Error('portable_memory_signing_failed');
  bundle.signatureAlgorithm=signer.algorithm || 'identity-keyring'; bundle.signature=signature.toString('base64url');
  return bundle;
}
async function importPortableMemory(bundle,{passphrase,verifier,maxBytes=16*1024*1024}={}) {
  if (!bundle || bundle.schema!=='heavenzfire.portable-memory.v1' || typeof passphrase!=='string' || passphrase.length<16 || typeof bundle.ciphertext!=='string' || typeof bundle.signature!=='string' || !verifier || typeof verifier.verify!=='function') throw new TypeError('portable_memory_bundle_invalid');
  const signatureOk=await verifier.verify(portableMemorySigningBytes(bundle),Buffer.from(bundle.signature,'base64url'));
  if (signatureOk!==true) throw new Error('portable_memory_signature_invalid');
  const salt=Buffer.from(bundle.salt,'base64url'),nonce=Buffer.from(bundle.nonce,'base64url'),tag=Buffer.from(bundle.tag,'base64url'),ciphertext=Buffer.from(bundle.ciphertext,'base64url');
  if (salt.length!==16 || nonce.length!==12 || tag.length!==16 || ciphertext.length>maxBytes) throw new Error('portable_memory_bounds_invalid');
  const key=crypto.scryptSync(passphrase,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  try {
    const d=crypto.createDecipheriv('aes-256-gcm',key,nonce); d.setAAD(Buffer.from('heavenzfire.portable-memory.v1:'+bundle.identityId)); d.setAuthTag(tag);
    const plain=Buffer.concat([d.update(ciphertext),d.final()]);
    if (sha256(plain).toString('hex')!==bundle.plaintextSha256) throw new Error('portable_memory_digest_mismatch');
    const payload=JSON.parse(plain.toString('utf8'));
    if (payload.schema!==bundle.schema || payload.identityId!==bundle.identityId || !Array.isArray(payload.records)) throw new Error('portable_memory_payload_invalid');
    return payload;
  } finally { key.fill(0); }
}
module.exports={didKeyFromEd25519,resolveDidKey,ChallengeStore,verifyWebAuthnAssertion,createHybridSigner,exportPortableMemory,importPortableMemory,portableMemorySigningBytes,createKeyringMemorySigner,createKeyringMemoryVerifier};
