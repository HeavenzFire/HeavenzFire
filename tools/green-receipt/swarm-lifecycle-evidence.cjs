'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
function canonical(v){if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v);}
function verifySignedDocument(document){if(!document||!document.signing||document.signing.algorithm!=='Ed25519')return false;const{signing,...body}=document;try{return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64'));}catch{return false;}}
function sha256(value){return crypto.createHash('sha256').update(value).digest('hex');}
function metricFrom(proof){const launch=proof&&proof.evidence&&proof.evidence.launch||{},cascade=proof&&proof.evidence&&proof.evidence.cascade||{},lm=launch.metrics||{};return{completedAgents:cascade.agentsCompleted,uniqueAgents:cascade.uniqueAgents,waves:cascade.waves,shards:cascade.shards,launchWorkers:lm.distinctPids,launchDots:lm.completed,launchCompleted:lm.completed,launchUniqueReceipts:lm.uniqueReceipts,launchVerifiedReceipts:lm.verifiedReceipts,killCount:lm.killCount,recoveries:lm.recoveries,launchReceiptSha256:launch.receiptSha256,cascadeProofSha256:cascade.proofSha256};}
function verifySwarmLifecycleEvidence(e,head){
 const fail=reason=>({valid:false,reason});
 if(!e||e.schema!=='heavenzfire.swarm-lifecycle-evidence.v1'||e.sourceCommitSha!==head)return fail('swarm_lifecycle_evidence_shape_or_commit_invalid');
 if(e.status==='GAP')return e.proof===null&&e.proofSha256===null&&e.metric===null&&['SWARM_LIFECYCLE_PROOF_NOT_PROVIDED','SWARM_LIFECYCLE_PROOF_UNREADABLE'].includes(e.reason)?{valid:true,status:'GAP',reason:e.reason}:fail('swarm_lifecycle_gap_shape_invalid');
 if(e.status!=='PASS'||!e.proof||e.proofSha256!==sha256(Buffer.from(canonical(e.proof))))return fail('swarm_lifecycle_proof_digest_or_status_invalid');
 const p=e.proof,g=p.gates||{},l=p.evidence&&p.evidence.launch,c=p.evidence&&p.evidence.cascade,lm=l&&l.metrics||{},m=metricFrom(p);
 const valid=p.schema==='heavenzfire.head-proof-envelope.v1'&&p.commitSha===head&&p.evidence.requestedHeadSha===head&&p.signing&&p.signing.algorithm==='Ed25519'&&p.signing.verified===true&&verifySignedDocument(p)&&g.launch===true&&g.killRestart===true&&g.cascade===true&&g.commitBinding===true&&g.swarmLifecycle===true&&g.signature===true&&lm.completed===10000&&lm.uniqueReceipts===10000&&lm.verifiedReceipts===10000&&lm.exactlyOnce===true&&lm.distinctPids>=256&&lm.peakLiveWorkers>=256&&lm.killCount===128&&lm.recoveries===128&&lm.errors===0&&lm.staleResultMessages===0&&c.agentsCompleted===10000&&c.uniqueAgents===10000&&c.waves===6&&c.shards===120&&/^[a-f0-9]{64}$/.test(m.launchReceiptSha256||'')&&/^[a-f0-9]{64}$/.test(m.cascadeProofSha256||'')&&canonical(e.metric)===canonical(m);
 return valid?{valid:true,status:'PASS',reason:null,metric:m}:fail('swarm_lifecycle_forked_or_cascade_receipt_invalid');
}
function inspectSwarmLifecycleReceipt(file,head){
 if(!file||!fs.existsSync(file))return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_NOT_PROVIDED',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};
 let proof;try{proof=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_UNREADABLE',metric:null,sourceCommitSha:head,proof:null,proofSha256:null};}
 const evidence={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,metric:metricFrom(proof),sourceCommitSha:head,proof,proofSha256:sha256(Buffer.from(canonical(proof)))};
 const checked=verifySwarmLifecycleEvidence(evidence,head);return checked.valid?evidence:{...evidence,status:'FAIL',reason:checked.reason,metric:null};
}
module.exports={canonical,sha256,verifySignedDocument,metricFrom,verifySwarmLifecycleEvidence,inspectSwarmLifecycleReceipt};
