'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
function verify(r,expectedHead){
 const fail=reason=>({valid:false,status:'FAIL',reason});
 if(!r||typeof r!=='object'||!r.payload)return fail('receipt_shape_invalid');
 const p=r.payload;
 if(p.schema!=='heavenzfire.live-inference-receipt.v1'||!/^[a-f0-9]{40}$/.test(p.source_head||''))return fail('receipt_payload_or_source_head_invalid');
 if(r.canonicalization!=='Node JSON.stringify(payload) insertion order, Ed25519 over UTF-8 bytes')return fail('canonicalization_invalid');
 const bytes=Buffer.from(JSON.stringify(p),'utf8'),digest=crypto.createHash('sha256').update(bytes).digest('hex');
 if(digest!==r.canonical_sha256)return fail('canonical_hash_mismatch');
 let signatureValid=false;try{const key=crypto.createPublicKey(r.public_key_pem),signature=Buffer.from(r.signature_base64,'base64');signatureValid=signature.length===64&&crypto.verify(null,bytes,key,signature);}catch{}
 if(!signatureValid||r.verify!==true)return fail('ed25519_signature_invalid');
 if(p.model!=='qwen2.5:0.5b'||p.model_blob_sha256!=='c5396e06af294bd101b30dce59131a76d2b773e76950acc870eda801d3ab0515'||p.engine!=='llama-server (Ollama-bundled llama.cpp)'||p.endpoint!=='127.0.0.1:18080/completion'||p.tokens_predicted!==100||p.network!=='loopback-only'||p.spend_usd!==0)return fail('receipt_claims_invalid');
 if(!/^[a-f0-9]{40}$/.test(expectedHead||''))return fail('expected_head_invalid');
 const base={valid:true,cryptographicallyVerified:true,sourceHead:p.source_head,expectedHead,canonicalSha256:digest,sourceFileSha256Claimed:r.file_sha256,sourceFileSha256IndependentlyVerified:false};
 return p.source_head===expectedHead?{...base,status:'PASS',reason:null,exactHeadBound:true}:{...base,status:'HOLD',reason:'source_head_mismatch',exactHeadBound:false};
}
function verifyFile(file,expectedHead,expectedFileSha256){
 const raw=fs.readFileSync(file),actualFileSha256=crypto.createHash('sha256').update(raw).digest('hex');
 if(actualFileSha256!==expectedFileSha256)return{valid:false,status:'FAIL',reason:'receipt_file_hash_mismatch',actualFileSha256,expectedFileSha256};
 return{...verify(JSON.parse(raw.toString('utf8')),expectedHead),actualFileSha256};
}
if(require.main===module){
 const[file,head]=process.argv.slice(2);
 if(!file||!head)throw Error('usage: verify-zdh-live-inference-receipt.cjs receipt.json expected-head');
 const manifest=JSON.parse(fs.readFileSync('production-freeze/manifest.json','utf8'));
 const expected=manifest.evidence?.zdhLiveInferenceReceipt?.receiptFileSha256;
 const result=verifyFile(file,head,expected);
 console.log(JSON.stringify(result));
 if(!result.valid)process.exitCode=1;
}
module.exports={verify,verifyFile};
