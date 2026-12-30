'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {canonical,sha256,verifyReceipt}=require('./verify-receipt.cjs');
const {evaluateLiveInferenceReceipt,canonical:evidenceCanonical}=require('./inference-evidence.cjs');
const {signEnvelope}=require('../readiness/head-proof.cjs');
const {canonical:swarmCanonical,sha256:swarmSha256,metricFrom}=require('./swarm-lifecycle-evidence.cjs');
const pair=crypto.generateKeyPairSync('ed25519'),commit='a'.repeat(40),tree='b'.repeat(40),now=Date.parse('2026-12-29T04:00:00.000Z');
const environment={node:'v22',platform:'linux'},testGroups=[{name:'unit',tests:12,passed:12,failed:0}];
function makeLiveReceipt(){const keys=crypto.generateKeyPairSync('ed25519'),u={schema:'heavenzfire.live-inference-throughput.v1',status:'PASS',generatedAt:new Date(now).toISOString(),engine:'ollama',source:'local-engine',modelId:'qwen2.5:0.5b',liveInferenceCount:1,suppliedResultCount:0,requestedTokenCount:100,latencyMs:10000,requestLatencyMs:11000,tokenCount:100,tokensPerSecond:10,inputSha256:'c'.repeat(64),outputSha256:'d'.repeat(64),reason:null,modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'100-token generation only from preinstalled local runtime and existing local model cache; no pulls or external network calls',runtimeEndpoint:'http://127.0.0.1:11434',sourceCommitSha:commit,sourceTreeSha:tree};const signature=crypto.sign(null,Buffer.from(evidenceCanonical(u)),keys.privateKey).toString('base64');return{...u,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}};}
function makeGapReceipt(){const keys=crypto.generateKeyPairSync('ed25519'),u={schema:'heavenzfire.live-inference-throughput.v1',status:'GAP',generatedAt:new Date(now).toISOString(),engine:null,runtimeEndpoint:null,source:'none',modelId:null,liveInferenceCount:0,suppliedResultCount:0,requestedTokenCount:100,latencyMs:null,requestLatencyMs:null,tokenCount:0,tokensPerSecond:null,inputSha256:null,outputSha256:null,reason:'NO_PREINSTALLED_RUNTIME_AND_MODEL_PAIR',modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'100-token generation only from preinstalled local runtime and existing local model cache; no pulls or external network calls',sourceCommitSha:commit,sourceTreeSha:tree};const signature=crypto.sign(null,Buffer.from(evidenceCanonical(u)),keys.privateKey).toString('base64');return{...u,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}};}
function makeSwarmEvidence(){
 const {RUNS,SOURCE_HEAD,TESTED_COMMIT,metricFrom}=require('../../production-freeze/lifecycle-run-evidence.cjs');
 const keys=crypto.generateKeyPairSync('ed25519');
 const launchProof={schema:'heavenzfire.exact-entrypoint-kill-restart-proof.v1',entrypoint:'tools/swarm/launch-10k.cjs',testedCommit:TESTED_COMMIT,workload:{workers:128,dots:10000},interruption:{signal:'SIGKILL'},restart:{exitCode:0,sameStateNamespace:true},exactlyOnce:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,receiptCount:10000,invariant:true},measured:{dotsPerSecond:874.2,peakLiveWorkers:128,recoveryCount:0}};
 const raw=Buffer.from(JSON.stringify(launchProof,null,2)+'\\n'),signature=crypto.sign(null,raw,keys.privateKey).toString('base64'),digest=crypto.createHash('sha256').update(raw).digest('hex'),runs={};
 for(const spec of RUNS)runs[spec.key]={id:spec.id,status:'completed',conclusion:'success',headSha:SOURCE_HEAD,repositoryId:875204738,jobs:spec.jobs.map(name=>({name,status:'completed',conclusion:'success'})),artifact:spec.artifact?{id:spec.artifact.id,digest:'sha256:'+spec.artifact.sha256,expired:false,downloadSha256:spec.artifact.sha256}:null};
 Object.assign(runs.launch,{proof:launchProof,proofRawBase64:raw.toString('base64'),signature,publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),proofSha256:digest,proofDeclaredSha256:digest});
 const evidence={schema:'heavenzfire.github-lifecycle-run-evidence.v1',repository:'HeavenzFire/HeavenzFire',repositoryId:875204738,sourceHead:SOURCE_HEAD,targetHead:commit,ancestry:{sourceHeadAncestor:true,testedCommitParentIncludesSourceHead:true,measuredPathsUnchanged:true},runs};
 return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,sourceCommitSha:commit,proof:evidence,proofSha256:swarmSha256(Buffer.from(swarmCanonical(evidence))),metric:metricFrom(evidence)};
}
const inferenceEvidence=evaluateLiveInferenceReceipt(makeLiveReceipt(),commit,tree);
if(inferenceEvidence.status!=='PASS')throw new Error('test_live_receipt_invalid:'+JSON.stringify(inferenceEvidence.errors));
const swarmLifecycleEvidence=makeSwarmEvidence();
const gates=[
 {name:'consensus',status:'pass',metric:0.67},
 {name:'inferenceThroughput',status:'pass',metric:10},
 {name:'swarmLifecycle',status:'pass',metric:swarmLifecycleEvidence.metric},
 {name:'controlCharacters',status:'pass',metric:0},
 {name:'tests',status:'pass',metric:{passed:12,failed:0}}
];
function signed(overrides={}){
 const envelope={commitSha:commit,envFingerprint:sha256(environment),testSuiteHash:sha256(testGroups),gates:gates.map(g=>({...g})),timestamp:new Date(now).toISOString(),runnerId:'local-test',...(overrides.envelope||{})};
 const payload={schema:'heavenzfire.local-green-receipt.v1',commit,tree,environment,testGroups,inferenceEvidence:structuredClone(overrides.inferenceEvidence||inferenceEvidence),swarmLifecycleEvidence:structuredClone(overrides.swarmLifecycleEvidence||swarmLifecycleEvidence),envelope};
 if(overrides.environment)payload.environment=overrides.environment;if(overrides.testGroups)payload.testGroups=overrides.testGroups;if(overrides.gates)payload.envelope.gates=overrides.gates;if(overrides.timestamp)payload.envelope.timestamp=overrides.timestamp;
 return{algorithm:'Ed25519',payload,signature:crypto.sign(null,Buffer.from(canonical(payload)),pair.privateKey).toString('base64')};
}
const check=(r,expected=commit,clock=now)=>verifyReceipt(r,pair.publicKey,expected,clock);
test('canonical JSON recursively sorts keys and a signed receipt verifies',()=>{assert.equal(canonical({z:1,a:{y:2,b:3}}),'{"a":{"b":3,"y":2},"z":1}');assert.equal(check(signed()).ok,true);assert.equal(check(signed()).offlineEligible,true);});
test('tampered metric is rejected by Ed25519 signature verification',()=>{const r=signed();r.payload.envelope.gates[1].metric=99;assert.equal(check(r).reason,'signature_invalid');});
test('25-hour-old receipt is expired',()=>assert.equal(check(signed(),commit,now+25*60*60*1000).reason,'receipt_expired_or_future'));
test('wrong current commit is rejected',()=>assert.equal(check(signed(),'d'.repeat(40)).reason,'commit_mismatch'));
test('consensus threshold rejects 0.66 and accepts 0.67',()=>{const low=gates.map(g=>({...g}));low[0].metric=0.66;assert.equal(check(signed({gates:low})).reason,'gate_failed:consensus');assert.equal(check(signed()).ok,true);});
test('missing required gate is rejected',()=>assert.equal(check(signed({gates:gates.slice(1)})).reason,'missing_or_extra_gate'));
test('zero live inference is an explicit GAP and never production eligible',()=>{const gap=evaluateLiveInferenceReceipt(makeGapReceipt(),commit,tree),gs=gates.map(g=>({...g}));gs[1]={name:'inferenceThroughput',status:'gap',metric:null};const r=check(signed({gates:gs,inferenceEvidence:gap}));assert.equal(gap.status,'BLOCKED');assert.equal(r.ok,true);assert.equal(r.readiness,'HOLD');assert.equal(r.offlineEligible,false);assert.deepEqual(r.gapGates,['inferenceThroughput']);});
test('missing swarm lifecycle proof is a signed GAP and never production eligible',()=>{const gap={schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'GAP',reason:'SWARM_LIFECYCLE_PROOF_NOT_PROVIDED',sourceCommitSha:commit,proof:null,proofSha256:null,metric:null},gs=gates.map(g=>({...g}));gs[2]={name:'swarmLifecycle',status:'gap',metric:null};const r=check(signed({gates:gs,swarmLifecycleEvidence:gap}));assert.equal(r.ok,true);assert.equal(r.readiness,'HOLD');assert.equal(r.offlineEligible,false);assert.deepEqual(r.gapGates,['swarmLifecycle']);});
test('evidence tampering fails its canonical SHA-256 fingerprint',()=>assert.equal(check(signed({environment:{node:'tampered'}})).reason,'environment_fingerprint_mismatch'));
test('signed receipt rejects tampered live-inference evidence digest',()=>{const r=signed();r.payload.inferenceEvidence.liveReceiptSha256='0'.repeat(64);r.signature=crypto.sign(null,Buffer.from(canonical(r.payload)),pair.privateKey).toString('base64');assert.equal(check(r).reason,'inference_evidence_invalid');});
test('signed receipt rejects stale or unsigned swarm proof',()=>{const r=signed();r.payload.swarmLifecycleEvidence.proofSha256='0'.repeat(64);r.signature=crypto.sign(null,Buffer.from(canonical(r.payload)),pair.privateKey).toString('base64');assert.equal(check(r).reason,'swarm_lifecycle_evidence_invalid');});
