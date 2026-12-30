'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function verifySignedDocument(document){
 if(!document||!document.signing||document.signing.algorithm!=='Ed25519'||document.signing.verified!==true)return false;
 const{signing,...body}=document;
 try{
  const key=crypto.createPublicKey(signing.publicKey);
  const bytes=signing.signedBytesFormat==='json-pretty-v1'
   ?Buffer.from(JSON.stringify(body,null,2)+'\n')
   :Buffer.from(canonical(body));
  return crypto.verify(null,bytes,key,Buffer.from(signing.signature,'base64'));
 }catch{return false;}
}
function sha256(value){return crypto.createHash('sha256').update(value).digest('hex');}
function metricFrom(proof){
 if(proof&&proof.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'){
  const once=proof.exactlyOnce||{},workload=proof.workload||{};
  return{proofType:'exact-entrypoint-kill-restart',testedCommit:proof.testedCommit,workers:workload.workers,dots:workload.dots,
   completed:once.completed,uniqueReceipts:once.uniqueReceipts,verifiedReceipts:once.verifiedReceipts,
   receiptCount:once.receiptCount,exactlyOnce:once.invariant,killCount:proof.killCount,recoveries:proof.recoveries,
   launchReceiptSha256:proof.entrypointReceiptSha256};
 }
 const launch=proof&&proof.evidence&&proof.evidence.launch||{},cascade=proof&&proof.evidence&&proof.evidence.cascade||{},lm=launch.metrics||{};
 return{completedAgents:cascade.agentsCompleted,uniqueAgents:cascade.uniqueAgents,waves:cascade.waves,shards:cascade.shards,
  launchCompleted:lm.completed,launchUniqueReceipts:lm.uniqueReceipts,launchVerifiedReceipts:lm.verifiedReceipts,
  launchReceiptSha256:launch.receiptSha256,cascadeProofSha256:cascade.proofSha256};
}
function verifyExactKillRestartProof(p,head){
 const once=p.exactlyOnce||{},w=p.workload||{},i=p.interruption||{},r=p.restart||{},m=metricFrom(p);
 const valid=p.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'&&p.entrypoint==='tools/swarm/launch-10k.cjs'&&
  p.testedCommit===head&&/^[a-f0-9]{40}$/.test(p.testedCommit||'')&&w.workers===128&&w.dots===10000&&
  i.signal==='SIGKILL'&&i.firstExitSignal==='SIGKILL'&&i.workerKillCount>0&&i.orchestratorKillCount===1&&i.restartRecoveredPending>0&&
  i.killCount===i.workerKillCount+i.orchestratorKillCount&&p.killCount===i.killCount&&p.recoveries===i.workerKillCount+i.restartRecoveredPending&&
  p.measured&&p.measured.recoveryCount===p.recoveries&&r.exitCode===0&&r.sameStateNamespace===true&&
  once.completed===10000&&once.uniqueReceipts===10000&&once.verifiedReceipts===10000&&once.receiptCount===10000&&once.invariant===true&&
  /^[a-f0-9]{64}$/.test(p.entrypointReceiptSha256||'')&&verifySignedDocument(p);
 return valid?{valid:true,status:'PASS',reason:null,metric:m}:{valid:false,reason:'exact_entrypoint_kill_restart_proof_invalid'};
}
function verifySwarmLifecycleEvidence(e,head){
 const fail=reason=>({valid:false,reason});
 if(!e||e.schema!=='heavenzfire.swarm-lifecycle-evidence.v1'||e.sourceCommitSha!==head)return fail('swarm_lifecycle_evidence_shape_or_commit_invalid');
 if(e.status==='GAP')return e.proof===null&&e.proofSha256===null&&e.metric===null&&['SWARM_LIFECYCLE_PROOF_NOT_PROVIDED','SWARM_LIFECYCLE_PROOF_UNREADABLE'].includes(e.reason)?{valid:true,status:'GAP',reason:e.reason}:fail('swarm_lifecycle_gap_shape_invalid');
 if(e.status!=='PASS'||!e.proof||e.proofSha256!==sha256(Buffer.from(canonical(e.proof))))return fail('swarm_lifecycle_proof_digest_or_status_invalid');
 const p=e.proof;
 if(p.schema==='heavenzfire.exact-entrypoint-kill-restart-proof.v1'){
  const checked=verifyExactKillRestartProof(p,head);
  return checked.valid&&canonical(e.metric)===canonical(checked.metric)?checked:fail(checked.reason||'swarm_lifecycle_metric_mismatch');
 }
 const g=p.gates||{},l=p.evidence&&p.evidence.launch,c=p.evidence&&p.evidence.cascade,lm=l&&l.metrics||{},m=metricFrom(p);
 const valid=p.schema==='heavenzfire.head-proof-envelope.v1'&&p.commitSha===head&&p.evidence.requestedHeadSha===head&&p.signing&&p.signing.algorithm==='Ed25519'&&p.signing.verified===true&&verifySignedDocument(p)&&g.launch===true&&g.killRestart===true&&g.cascade===true&&g.commitBinding===true&&g.swarmLifecycle===true&&g.signature===true&&lm.completed===10000&&lm.uniqueReceipts===10000&&lm.verifiedReceipts===10000&&lm.exactlyOnce===true&&lm.distinctPids>=256&&lm.peakLiveWorkers>=256&&lm.killCount===128&&lm.recoveries===128&&lm.errors===0&&lm.staleResultMessages===0&&c.agentsCompleted===10000&&c.uniqueAgents===10000&&c.waves===6&&c.shards===120&&/^[a-f0-9]{64}$/.test(m.launchReceiptSha256||'')&&/^[a-f0-9]{64}$/.test(m.cascadeProofSha256||'')&&canonical(e.metric)===canonical(m);
 return valid?{valid:true,status:'PASS',reason:null,metric:m}:fail('swarm_lifecycle_forked_or_cascade_receipt_invalid');
}
function inspectSwarmLifecycleReceipt(file,head){
 if(!file||!fs.existsSync(file))return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_NOT_PROVIDED',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};
 let proof;try{proof=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_UNREADABLE',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};}
 const evidence={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,metric:metricFrom(proof),sourceCommitSha:head,proof,proofSha256:sha256(Buffer.from(canonical(proof)))};
 const checked=verifySwarmLifecycleEvidence(evidence,head);return checked.valid?evidence:{...evidence,status:'FAIL',reason:checked.reason,metric:null};
}
module.exports={canonical,sha256,verifySignedDocument,metricFrom,verifyExactKillRestartProof,verifySwarmLifecycleEvidence,inspectSwarmLifecycleReceipt};
