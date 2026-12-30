'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {URL}=require('node:url');
const HASH=/^[a-f0-9]{64}$/,COMMIT=/^[a-f0-9]{40}$/;
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function sha256(v){return crypto.createHash('sha256').update(v).digest('hex');}
function loopbackCompletion(value){try{const u=new URL(value),h=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');return u.protocol==='http:'&&!u.username&&!u.password&&!u.search&&!u.hash&&(h==='localhost'||h==='::1'||/^127(?:\.\d{1,3}){3}$/.test(h))&&u.pathname==='/completion';}catch{return false;}}
function validateShape(e){
 if(!e||typeof e!=='object'||e.schema!=='heavenzfire.zdh-external-inference-evidence.v1')return'EXTERNAL_EVIDENCE_SCHEMA_INVALID';
 if(e.engine!=='llama-server'||!loopbackCompletion(e.endpoint)||e.model!=='qwen2.5:0.5b')return'EXTERNAL_RUNTIME_NOT_ALLOWED';
 if(!Number.isFinite(e.wall_ms)||e.wall_ms<=0||e.tokens_predicted!==100||!Number.isSafeInteger(e.tokens_evaluated)||e.tokens_evaluated<0||!Number.isFinite(e.predicted_per_second)||e.predicted_per_second<=0)return'EXTERNAL_METRICS_INVALID';
 if(typeof e.timestamp!=='string'||!Number.isFinite(Date.parse(e.timestamp)))return'EXTERNAL_TIMESTAMP_INVALID';
 if(!HASH.test(e.blob_sha256||'')||!HASH.test(e.receipt_sha256||''))return'EXTERNAL_HASH_FORMAT_INVALID';
 return null;
}
function verifyExternalZdhEvidence(e,expectedCommit,expectedTree){
 const error=validateShape(e);if(error)return{valid:false,status:'INVALID',reason:error};
 if(!e.original_receipt_raw||!e.original_blob_raw||!e.public_key_pem)return{valid:true,status:'PENDING_ORIGINAL',reason:'ORIGINAL_SIGNED_RECEIPT_BLOB_AND_PUBLIC_KEY_REQUIRED_FOR_EXACT_HEAD_PASS',metric:null,source:'external-zdh-reported',wallMs:e.wall_ms,enginePredictedPerSecond:e.predicted_per_second};
 if(!COMMIT.test(expectedCommit||'')||!/^[a-f0-9]{40}$/.test(expectedTree||''))return{valid:false,status:'INVALID',reason:'EXPECTED_HEAD_INVALID'};
 const receiptBytes=Buffer.from(e.original_receipt_raw,'utf8'),blobBytes=Buffer.from(e.original_blob_raw,'utf8');
 if(sha256(receiptBytes)!==e.receipt_sha256||sha256(blobBytes)!==e.blob_sha256)return{valid:false,status:'INVALID',reason:'ORIGINAL_CONTENT_HASH_MISMATCH'};
 let receipt;try{receipt=JSON.parse(e.original_receipt_raw);}catch{return{valid:false,status:'INVALID',reason:'ORIGINAL_RECEIPT_JSON_INVALID'};}
 const signing=receipt.signing;if(!signing||signing.algorithm!=='Ed25519'||typeof signing.signature!=='string')return{valid:false,status:'INVALID',reason:'ORIGINAL_SIGNATURE_MISSING'};
 if(receipt.sourceCommitSha!==expectedCommit||receipt.sourceTreeSha!==expectedTree)return{valid:false,status:'INVALID',reason:'ORIGINAL_EXACT_HEAD_MISMATCH'};
 if(receipt.engine!=='llama-server'||receipt.modelId!=='qwen2.5:0.5b'||receipt.runtimeEndpoint!=='http://127.0.0.1:18080/completion'||receipt.tokenCount!==100||receipt.wallMs!==e.wall_ms||receipt.tokensPerSecond!==e.predicted_per_second)return{valid:false,status:'INVALID',reason:'ORIGINAL_METRICS_MISMATCH'};
 const{signing:ignored,...unsigned}=receipt;
 try{const key=crypto.createPublicKey(e.public_key_pem),embedded=crypto.createPublicKey(signing.publicKey);if(key.export({type:'spki',format:'der'}).compare(embedded.export({type:'spki',format:'der'}))!==0||!crypto.verify(null,Buffer.from(canonical(unsigned)),key,Buffer.from(signing.signature,'base64')))return{valid:false,status:'INVALID',reason:'ORIGINAL_SIGNATURE_INVALID'};}catch{return{valid:false,status:'INVALID',reason:'ORIGINAL_SIGNATURE_INVALID'};}
 return{valid:true,status:'PASS',reason:null,metric:e.predicted_per_second,source:'external-zdh-signed',wallMs:e.wall_ms,enginePredictedPerSecond:e.predicted_per_second,sourceCommitSha:expectedCommit,sourceTreeSha:expectedTree};
}
function inspectExternalZdhEvidence(file,commit,tree){if(!file)return{valid:true,status:'PENDING_ORIGINAL',reason:'EXTERNAL_ZDH_EVIDENCE_NOT_CONFIGURED',metric:null};try{return verifyExternalZdhEvidence(JSON.parse(fs.readFileSync(file,'utf8')),commit,tree);}catch{return{valid:false,status:'INVALID',reason:'EXTERNAL_ZDH_EVIDENCE_UNREADABLE'};}}
module.exports={canonical,sha256,loopbackCompletion,validateShape,verifyExternalZdhEvidence,inspectExternalZdhEvidence};
