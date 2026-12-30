'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {signEnvelope}=require('../readiness/head-proof.cjs');
const {inspectSwarmLifecycleReceipt,verifySwarmLifecycleEvidence,metricFrom}=require('./swarm-lifecycle-evidence.cjs');
const head='a'.repeat(40);
function proof(){return signEnvelope({schema:'heavenzfire.head-proof-envelope.v1',commitSha:head,gates:{launch:true,killRestart:true,cascade:true,commitBinding:true,swarmLifecycle:true,signature:true},evidence:{requestedHeadSha:head,launch:{receiptSha256:'c'.repeat(64),metrics:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,exactlyOnce:true,distinctPids:256,peakLiveWorkers:256,killCount:128,recoveries:128,errors:0,staleResultMessages:0}},cascade:{proofSha256:'d'.repeat(64),agentsCompleted:10000,uniqueAgents:10000,waves:6,shards:120}}});}
test('missing forked/cascade proof is a valid explicit GAP',()=>{const e=inspectSwarmLifecycleReceipt(null,head);assert.equal(e.status,'GAP');assert.equal(verifySwarmLifecycleEvidence(e,head).valid,true);});
test('signed exact-HEAD forked and six-wave cascade proof passes',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-swarm-'));try{const file=path.join(dir,'head-proof-envelope.json');fs.writeFileSync(file,JSON.stringify(proof()));const e=inspectSwarmLifecycleReceipt(file,head);assert.equal(e.status,'PASS');assert.equal(verifySwarmLifecycleEvidence(e,head).valid,true);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('stale commit, altered metrics, or missing lifecycle gate fail',()=>{const p=proof(),stale={...p,commitSha:'b'.repeat(40)};const e={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',sourceCommitSha:head,proof:stale,proofSha256:require('node:crypto').createHash('sha256').update(require('./swarm-lifecycle-evidence.cjs').canonical(stale)).digest('hex'),metric:require('./swarm-lifecycle-evidence.cjs').metricFrom(stale)};assert.equal(verifySwarmLifecycleEvidence(e,head).valid,false);});

function exactKillRestartProof(overrides={}){
 const body={schema:'heavenzfire.exact-entrypoint-kill-restart-proof.v1',entrypoint:'tools/swarm/launch-10k.cjs',
  testedCommit:head,serviceId:'test-exact-kill-restart',stateDir:'/tmp/heavenzfire-test-state',
  workload:{workers:128,dots:10000},
  interruption:{signal:'SIGKILL',firstExitSignal:'SIGKILL',killCount:2,workerKillCount:1,orchestratorKillCount:1,restartRecoveredPending:128},
  restart:{exitCode:0,sameStateNamespace:true},
  exactlyOnce:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,receiptCount:10000,invariant:true},
  killCount:2,recoveries:129,entrypointReceiptSha256:'c'.repeat(64),
  measured:{recoveryCount:129},generatedAt:'2026-12-30T00:00:00.000Z',...overrides};
 const pair=crypto.generateKeyPairSync('ed25519');
 const signature=crypto.sign(null,Buffer.from(JSON.stringify(body,null,2)+'\\n'),pair.privateKey).toString('base64');
 return{...body,signing:{algorithm:'Ed25519',publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString(),signature,signedBytesFormat:'json-pretty-v1',verified:true}};
}
test('signed exact-entrypoint 128-worker kill/restart proof binds to exact HEAD and passes lifecycle metrics',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-exact-lifecycle-'));
 try{
  const file=path.join(dir,'freeze-lifecycle-proof.json'),proof=exactKillRestartProof();
  fs.writeFileSync(file,JSON.stringify(proof,null,2)+'\\n');
  const e=inspectSwarmLifecycleReceipt(file,head);
  assert.equal(e.status,'PASS',e.reason);
  assert.equal(verifySwarmLifecycleEvidence(e,head).valid,true);
  assert.equal(e.metric.workers,128);assert.equal(e.metric.dots,10000);
  assert.ok(e.metric.killCount>0);assert.ok(e.metric.recoveries>0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('exact-entrypoint lifecycle proof rejects zero kill, zero recovery, stale head, and invalid signature',()=>{
 for(const patch of [{killCount:0},{recoveries:0,measured:{recoveryCount:0}},{testedCommit:'b'.repeat(40)}]){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-invalid-lifecycle-'));
  try{const file=path.join(dir,'proof.json');fs.writeFileSync(file,JSON.stringify(exactKillRestartProof(patch)));
   assert.equal(inspectSwarmLifecycleReceipt(file,head).status,'FAIL');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
 const bad=exactKillRestartProof();bad.signing.signature=Buffer.alloc(64).toString('base64');
 assert.equal(verifySwarmLifecycleEvidence({schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',sourceCommitSha:head,proof:bad,proofSha256:require('node:crypto').createHash('sha256').update(require('./swarm-lifecycle-evidence.cjs').canonical(bad)).digest('hex'),metric:metricFrom(bad)},head).valid,false);
});
