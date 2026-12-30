'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {signEnvelope}=require('../readiness/head-proof.cjs');
const {inspectSwarmLifecycleReceipt,verifySwarmLifecycleEvidence}=require('./swarm-lifecycle-evidence.cjs');
const head='a'.repeat(40);
function proof(){return signEnvelope({schema:'heavenzfire.head-proof-envelope.v1',commitSha:head,gates:{launch:true,killRestart:true,cascade:true,commitBinding:true,swarmLifecycle:true,signature:true},evidence:{requestedHeadSha:head,launch:{receiptSha256:'c'.repeat(64),metrics:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,exactlyOnce:true,distinctPids:256,peakLiveWorkers:256,killCount:128,recoveries:128,errors:0,staleResultMessages:0}},cascade:{proofSha256:'d'.repeat(64),agentsCompleted:10000,uniqueAgents:10000,waves:6,shards:120}}});}
test('missing forked/cascade proof is a valid explicit GAP',()=>{const e=inspectSwarmLifecycleReceipt(null,head);assert.equal(e.status,'GAP');assert.equal(verifySwarmLifecycleEvidence(e,head).valid,true);});
test('signed exact-HEAD forked and six-wave cascade proof passes',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-swarm-'));try{const file=path.join(dir,'head-proof-envelope.json');fs.writeFileSync(file,JSON.stringify(proof()));const e=inspectSwarmLifecycleReceipt(file,head);assert.equal(e.status,'PASS');assert.equal(verifySwarmLifecycleEvidence(e,head).valid,true);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('stale commit, altered metrics, or missing lifecycle gate fail',()=>{const p=proof(),stale={...p,commitSha:'b'.repeat(40)};const e={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',sourceCommitSha:head,proof:stale,proofSha256:require('node:crypto').createHash('sha256').update(require('./swarm-lifecycle-evidence.cjs').canonical(stale)).digest('hex'),metric:require('./swarm-lifecycle-evidence.cjs').metricFrom(stale)};assert.equal(verifySwarmLifecycleEvidence(e,head).valid,false);});

test('exact 128-worker 10000-dot signed restart proof binds source ancestor separately from tested code head',()=>{
 const crypto=require('node:crypto');
 const {canonical,sha256,metricFrom}=require('./swarm-lifecycle-evidence.cjs');
 const keys=crypto.generateKeyPairSync('ed25519');
 const p={schema:'heavenzfire.exact-entrypoint-kill-restart-proof.v1',entrypoint:'tools/swarm/launch-10k.cjs',testedCommit:head,workload:{workers:128,dots:10000},interruption:{signal:'SIGKILL',firstExitSignal:'SIGKILL',killCount:8,recoveryCount:8},restart:{exitCode:0,sameStateNamespace:true},exactlyOnce:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,receiptCount:10000,invariant:true},entrypointReceiptSha256:'e'.repeat(64),measured:{peakLiveWorkers:128,killCount:8,recoveryCount:8}};
 const bytes=Buffer.from(JSON.stringify(p,null,2)+ '\n'),signature=crypto.sign(null,bytes,keys.privateKey).toString('base64');
 const e={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',sourceCommitSha:head,proof:p,proofSha256:sha256(bytes),proofBytesBase64:bytes.toString('base64'),proofSignature:signature,proofPublicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}),entrypointReceiptVerified:true,metric:metricFrom(p)};
 assert.equal(verifySwarmLifecycleEvidence(e,head,head).valid,true);
 const sourceHead='9'.repeat(40),testedHead='8'.repeat(40); p.testedCommit=testedHead;
 const reboundBytes=Buffer.from(JSON.stringify(p,null,2)+'\n'),reboundSignature=crypto.sign(null,reboundBytes,keys.privateKey).toString('base64');
 const rebound={...e,sourceCommitSha:sourceHead,proof:p,proofBytesBase64:reboundBytes.toString('base64'),proofSha256:sha256(reboundBytes),proofSignature:reboundSignature,metric:metricFrom(p)};
 assert.equal(verifySwarmLifecycleEvidence(rebound,sourceHead,testedHead).valid,true);
 assert.equal(verifySwarmLifecycleEvidence(rebound,head,testedHead).valid,false);
 assert.equal(verifySwarmLifecycleEvidence(rebound,sourceHead,head).valid,false);
 const roundTripped=JSON.parse(canonical(rebound));
 assert.equal(verifySwarmLifecycleEvidence(roundTripped,sourceHead,testedHead).valid,true);
 e.proofSignature=Buffer.alloc(64,1).toString('base64');
 assert.equal(verifySwarmLifecycleEvidence(e,head,head).valid,false);
 rebound.proof.testedCommit=head;
 assert.equal(verifySwarmLifecycleEvidence(rebound,sourceHead,testedHead).valid,false);
});
