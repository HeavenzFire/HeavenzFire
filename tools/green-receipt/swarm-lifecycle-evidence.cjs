'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {verifySignedDocument,canonical}=require('../readiness/head-proof.cjs');
function sha256(v){return crypto.createHash('sha256').update(v).digest('hex');}
function metricFrom(p){const l=p&&p.evidence&&p.evidence.launch||{},c=p&&p.evidence&&p.evidence.cascade||{};return{completedAgents:c.agentsCompleted,uniqueAgents:c.uniqueAgents,waves:6,shards:c.shards,launchReceiptSha256:l.receiptSha256,cascadeProofSha256:c.proofSha256};}
function verifySwarmLifecycleEvidence(e,head){
 const fail=reason=>({valid:false,reason});
 if(!e||e.schema!=='heavenzfire.swarm-lifecycle-evidence.v1'||e.sourceCommitSha!==head)return fail('swarm_lifecycle_evidence_shape_or_commit_invalid');
 if(e.status==='GAP')return e.proof===null&&e.proofSha256===null&&e.metric===null&&['SWARM_LIFECYCLE_PROOF_NOT_PROVIDED','SWARM_LIFECYCLE_PROOF_UNREADABLE'].includes(e.reason)?{valid:true,status:'GAP',reason:e.reason}:fail('swarm_lifecycle_gap_shape_invalid');
 if(e.status!=='PASS'||!e.proof||e.proofSha256!==sha256(Buffer.from(canonical(e.proof))))return fail('swarm_lifecycle_proof_digest_or_status_invalid');
 const p=e.proof,g=p.gates||{},l=p.evidence&&p.evidence.launch,c=p.evidence&&p.evidence.cascade,lm=l&&l.metrics||{},m=metricFrom(p);
 const valid=p.schema==='heavenzfire.head-proof-envelope.v1'&&p.commitSha===head&&p.evidence.requestedHeadSha===head&&p.signing&&p.signing.algorithm==='Ed25519'&&p.signing.verified===true&&verifySignedDocument(p)&&g.launch===true&&g.killRestart===true&&g.cascade===true&&g.commitBinding===true&&g.signature===true&&lm.completed===10000&&lm.uniqueReceipts===10000&&lm.verifiedReceipts===10000&&lm.exactlyOnce===true&&lm.distinctPids>=256&&lm.peakLiveWorkers>=256&&lm.killCount===128&&lm.recoveries===128&&lm.errors===0&&lm.staleResultMessages===0&&c.agentsCompleted===10000&&c.uniqueAgents===10000&&c.shards===120&&/^[a-f0-9]{64}$/.test(m.launchReceiptSha256||'')&&/^[a-f0-9]{64}$/.test(m.cascadeProofSha256||'')&&canonical(e.metric)===canonical(m);
 return valid?{valid:true,status:'PASS',reason:null,metric:m}:fail('swarm_lifecycle_forked_or_cascade_receipt_invalid');
}
function inspectSwarmLifecycleReceipt(file,head){
 if(!file||!fs.existsSync(file))return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_NOT_PROVIDED',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};
 let proof;try{proof=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_UNREADABLE',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};}
 const e={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,metric:metricFrom(proof),sourceCommitSha:head,proof,proofSha256:sha256(Buffer.from(canonical(proof)))};
 const checked=verifySwarmLifecycleEvidence(e,head);return checked.valid?e:{...e,status:'FAIL',reason:checked.reason,metric:null};
}
module.exports={sha256,verifySwarmLifecycleEvidence,inspectSwarmLifecycleReceipt};
