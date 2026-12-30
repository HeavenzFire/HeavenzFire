'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function sha256(value){return crypto.createHash('sha256').update(value).digest('hex');}
function verifySignedDocument(document){if(!document||!document.signing||document.signing.algorithm!=='Ed25519')return false;const{signing,...body}=document;try{return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64'));}catch{return false;}}
function metricFrom(proof){
 if(proof&&proof.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'){
  const once=proof.exactlyOnce||{},measured=proof.measured||{},interruption=proof.interruption||{};
  return{source:'exact-entrypoint-kill-restart',completedDots:once.completed,uniqueDots:once.uniqueReceipts,launchWorkers:measured.peakLiveWorkers,launchDots:proof.workload&&proof.workload.dots,launchCompleted:once.completed,launchUniqueReceipts:once.uniqueReceipts,launchVerifiedReceipts:once.verifiedReceipts,killCount:interruption.killCount,recoveries:interruption.recoveryCount,launchReceiptSha256:proof.entrypointReceiptSha256,restartProofSha256:sha256(Buffer.from(canonical(proof)))};
 }
 const launch=proof&&proof.evidence&&proof.evidence.launch||{},cascade=proof&&proof.evidence&&proof.evidence.cascade||{},lm=launch.metrics||{};
 return{completedAgents:cascade.agentsCompleted,uniqueAgents:cascade.uniqueAgents,waves:cascade.waves,shards:cascade.shards,launchWorkers:lm.distinctPids,launchDots:lm.completed,launchCompleted:lm.completed,launchUniqueReceipts:lm.uniqueReceipts,launchVerifiedReceipts:lm.verifiedReceipts,killCount:lm.killCount,recoveries:lm.recoveries,launchReceiptSha256:launch.receiptSha256,cascadeProofSha256:cascade.proofSha256};
}
function verifySwarmLifecycleEvidence(e,sourceHead,testedCommit=sourceHead){
 const fail=reason=>({valid:false,reason});
 if(!e||e.schema!=='heavenzfire.swarm-lifecycle-evidence.v1'||e.sourceCommitSha!==sourceHead)return fail('swarm_lifecycle_evidence_shape_or_commit_invalid');
 if(e.status==='GAP')return e.proof===null&&e.proofSha256===null&&e.metric===null&&['SWARM_LIFECYCLE_PROOF_NOT_PROVIDED','SWARM_LIFECYCLE_PROOF_UNREADABLE'].includes(e.reason)?{valid:true,status:'GAP',reason:e.reason}:{valid:false,reason:'swarm_lifecycle_gap_shape_invalid'};
 if(e.status!=='PASS'||!e.proof)return fail('swarm_lifecycle_proof_digest_or_status_invalid');
 const p=e.proof;
 if(p.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'){
  // Canonical receipt serialization reorders nested object keys. Preserve and verify the original signed proof bytes.
  let bytes;
  try { bytes=typeof e.proofBytesBase64==='string'?Buffer.from(e.proofBytesBase64,'base64'):Buffer.from(JSON.stringify(p,null,2)+'\\n'); } catch {}
  let signatureValid=false,bytesBindProof=false;
  try {
   const decoded=JSON.parse(bytes.toString('utf8'));
   bytesBindProof=canonical(decoded)===canonical(p);
   signatureValid=bytesBindProof&&typeof e.proofSignature==='string'&&typeof e.proofPublicKeyPem==='string'&&crypto.verify(null,bytes,crypto.createPublicKey(e.proofPublicKeyPem),Buffer.from(e.proofSignature,'base64'));
  }catch{}
  const m=metricFrom(p),once=p.exactlyOnce||{},workload=p.workload||{},interruption=p.interruption||{},restart=p.restart||{},measured=p.measured||{};
  const valid=!!bytes&&bytesBindProof&&e.proofSha256===sha256(bytes)&&signatureValid&&e.entrypointReceiptVerified===true&&p.testedCommit===testedCommit&&p.entrypoint==='tools/swarm/launch-10k.cjs'&&workload.workers===128&&workload.dots===10000&&interruption.signal==='SIGKILL'&&interruption.firstExitSignal==='SIGKILL'&&Number.isSafeInteger(interruption.killCount)&&interruption.killCount>0&&Number.isSafeInteger(interruption.recoveryCount)&&interruption.recoveryCount>0&&restart.exitCode===0&&restart.sameStateNamespace===true&&once.completed===10000&&once.uniqueReceipts===10000&&once.verifiedReceipts===10000&&once.receiptCount===10000&&once.invariant===true&&measured.peakLiveWorkers===128&&measured.killCount===interruption.killCount&&measured.recoveryCount===interruption.recoveryCount&&/^[a-f0-9]{64}$/.test(p.entrypointReceiptSha256||'')&&canonical(e.metric)===canonical(m);
  return valid?{valid:true,status:'PASS',reason:null,metric:m}:fail('swarm_lifecycle_exact_entrypoint_kill_restart_invalid');
 }
 if(e.proofSha256!==sha256(Buffer.from(canonical(p))))return fail('swarm_lifecycle_proof_digest_or_status_invalid');
 const g=p.gates||{},l=p.evidence&&p.evidence.launch,c=p.evidence&&p.evidence.cascade,lm=l&&l.metrics||{},m=metricFrom(p);
 const valid=p.schema==='heavenzfire.head-proof-envelope.v1'&&p.commitSha===sourceHead&&p.evidence.requestedHeadSha===sourceHead&&p.signing&&p.signing.algorithm==='Ed25519'&&p.signing.verified===true&&verifySignedDocument(p)&&g.launch===true&&g.killRestart===true&&g.cascade===true&&g.commitBinding===true&&g.swarmLifecycle===true&&g.signature===true&&lm.completed===10000&&lm.uniqueReceipts===10000&&lm.verifiedReceipts===10000&&lm.exactlyOnce===true&&lm.distinctPids>=256&&lm.peakLiveWorkers>=256&&lm.killCount===128&&lm.recoveries===128&&lm.errors===0&&lm.staleResultMessages===0&&c.agentsCompleted===10000&&c.uniqueAgents===10000&&c.waves===6&&c.shards===120&&/^[a-f0-9]{64}$/.test(m.launchReceiptSha256||'')&&/^[a-f0-9]{64}$/.test(m.cascadeProofSha256||'')&&canonical(e.metric)===canonical(m);
 return valid?{valid:true,status:'PASS',reason:null,metric:m}:fail('swarm_lifecycle_forked_or_cascade_receipt_invalid');
}
function verifyEntrypointReceipt(file,proof){
 const dir=path.dirname(file),receiptDir=path.join(dir,'resumed-entrypoint');
 const receiptPath=path.join(receiptDir,'receipt.json'),signaturePath=path.join(receiptDir,'receipt.sig'),keyPath=path.join(receiptDir,'receipt-public-key.pem'),verificationPath=path.join(receiptDir,'receipt-verification.json'),workersPath=path.join(receiptDir,'worker-receipts.jsonl');
 const receiptBytes=fs.readFileSync(receiptPath),receipt=JSON.parse(receiptBytes.toString('utf8')),key=crypto.createPublicKey(fs.readFileSync(keyPath,'utf8')),signature=Buffer.from(fs.readFileSync(signaturePath,'utf8').trim(),'base64');
 if(sha256(receiptBytes)!==proof.entrypointReceiptSha256||!crypto.verify(null,receiptBytes,key,signature))return false;
 const m=receipt.metrics||{},inv=receipt.invocation||{};
 if(inv.workers!==128||inv.dots!==10000||m.completed!==10000||m.uniqueReceipts!==10000||m.verifiedReceipts!==10000||m.receiptCount!==10000||m.exactlyOnce!==true||m.errors!==0||m.peakLiveWorkers!==128)return false;
 const verification=JSON.parse(fs.readFileSync(verificationPath,'utf8'));
 if(verification.summarySignatureVerified!==true||verification.workerReceiptsVerified!==true||verification.workerReceiptCount!==10000||verification.verifiedWorkerReceiptCount!==10000||verification.receiptSha256!==proof.entrypointReceiptSha256)return false;
 const lines=fs.readFileSync(workersPath,'utf8').split(/\r?\n/).filter(Boolean);
 if(lines.length!==10000)return false;
 const ids=new Set();
 for(const line of lines){
  const record=JSON.parse(line),{signature:workerSignature,publicKey,...body}=record;
  if(typeof workerSignature!=='string'||typeof publicKey!=='string'||body.outcome!=='completed'||typeof body.dotId!=='string'||ids.has(body.dotId))return false;
  const workerKey=crypto.createPublicKey({key:Buffer.from(publicKey,'base64'),type:'spki',format:'der'});
  if(!crypto.verify(null,Buffer.from(JSON.stringify(body)),workerKey,Buffer.from(workerSignature,'base64')))return false;
  ids.add(body.dotId);
 }
 return ids.size===10000;
}
function inspectSwarmLifecycleReceipt(file,sourceHead,testedCommit=sourceHead){
 if(!file||!fs.existsSync(file))return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_NOT_PROVIDED',metric:null,sourceCommitSha:sourceHead,proof:null,proofSha256:null};
 let proof,raw;try{raw=fs.readFileSync(file);proof=JSON.parse(raw.toString('utf8'));}catch{return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_UNREADABLE',metric:null,sourceCommitSha:sourceHead,proof:null,proofSha256:null};}
 if(proof&&proof.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'){
  let proofSignature='',proofPublicKeyPem='',entrypointReceiptVerified=false;
  try{
   proofSignature=fs.readFileSync(file.replace(/\.json$/,'\.sig'),'utf8').trim();
   proofPublicKeyPem=fs.readFileSync(file.replace(/\.json$/,'-public-key.pem'),'utf8');
   const key=crypto.createPublicKey(proofPublicKeyPem);
   entrypointReceiptVerified=crypto.verify(null,raw,key,Buffer.from(proofSignature,'base64'))&&verifyEntrypointReceipt(file,proof);
  }catch{}
  const evidence={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,metric:metricFrom(proof),sourceCommitSha:sourceHead,proof,proofSha256:sha256(raw),proofBytesBase64:raw.toString('base64'),proofSignature,proofPublicKeyPem,entrypointReceiptVerified};
  const checked=verifySwarmLifecycleEvidence(evidence,sourceHead,testedCommit);
  return checked.valid?evidence:{...evidence,status:'FAIL',reason:checked.reason,metric:null};
 }
 const evidence={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,metric:metricFrom(proof),sourceCommitSha:sourceHead,proof,proofSha256:sha256(Buffer.from(canonical(proof)))};
 const checked=verifySwarmLifecycleEvidence(evidence,sourceHead,testedCommit);
 return checked.valid?evidence:{...evidence,status:'FAIL',reason:checked.reason,metric:null};
}
module.exports={canonical,sha256,verifySignedDocument,metricFrom,verifySwarmLifecycleEvidence,inspectSwarmLifecycleReceipt};
