'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {inspectBoundZdhEvidence}=require('./bound-evidence.cjs');
const {canonical,sha256,verifyReceipt}=require('./verify-receipt.cjs');
const {evaluateLiveInferenceReceipt,canonical:evidenceCanonical}=require('./inference-evidence.cjs');
const {signEnvelope}=require('../readiness/head-proof.cjs');
const {canonical:swarmCanonical,sha256:swarmSha256,metricFrom}=require('./swarm-lifecycle-evidence.cjs');
const pair=crypto.generateKeyPairSync('ed25519'),commit='a'.repeat(40),tree='b'.repeat(40),now=Date.parse('2026-12-29T04:00:00.000Z');
const environment={node:'v22',platform:'linux'},testGroups=[{name:'unit',tests:12,passed:12,failed:0}];
function makeLiveReceipt(){const keys=crypto.generateKeyPairSync('ed25519'),u={schema:'heavenzfire.live-inference-throughput.v1',status:'PASS',generatedAt:new Date(now).toISOString(),engine:'ollama',source:'local-engine',modelId:'qwen2.5:0.5b',liveInferenceCount:1,suppliedResultCount:0,requestedTokenCount:100,latencyMs:10000,requestLatencyMs:11000,tokenCount:100,tokensPerSecond:10,inputSha256:'c'.repeat(64),outputSha256:'d'.repeat(64),reason:null,modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'100-token generation only from preinstalled local runtime and existing local model cache; no pulls or external network calls',runtimeEndpoint:'http://127.0.0.1:11434',sourceCommitSha:commit,sourceTreeSha:tree};const signature=crypto.sign(null,Buffer.from(evidenceCanonical(u)),keys.privateKey).toString('base64');return{...u,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}};}
function makeGapReceipt(){const keys=crypto.generateKeyPairSync('ed25519'),u={schema:'heavenzfire.live-inference-throughput.v1',status:'GAP',generatedAt:new Date(now).toISOString(),engine:null,runtimeEndpoint:null,source:'none',modelId:null,liveInferenceCount:0,suppliedResultCount:0,requestedTokenCount:100,latencyMs:null,requestLatencyMs:null,tokenCount:0,tokensPerSecond:null,inputSha256:null,outputSha256:null,reason:'NO_PREINSTALLED_RUNTIME_AND_MODEL_PAIR',modelPulls:0,externalNetworkCalls:0,spendUsd:0,policy:'100-token generation only from preinstalled local runtime and existing local model cache; no pulls or external network calls',sourceCommitSha:commit,sourceTreeSha:tree};const signature=crypto.sign(null,Buffer.from(evidenceCanonical(u)),keys.privateKey).toString('base64');return{...u,signing:{algorithm:'Ed25519',publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature,verified:true}};}
function makeSwarmEvidence(head=commit){const proof=signEnvelope({schema:'heavenzfire.head-proof-envelope.v1',commitSha:head,gates:{launch:true,killRestart:true,cascade:true,commitBinding:true,swarmLifecycle:true,signature:true},evidence:{requestedHeadSha:head,launch:{receiptSha256:'e'.repeat(64),metrics:{completed:10000,uniqueReceipts:10000,verifiedReceipts:10000,exactlyOnce:true,distinctPids:256,peakLiveWorkers:256,killCount:128,recoveries:128,errors:0,staleResultMessages:0}},cascade:{proofSha256:'f'.repeat(64),agentsCompleted:10000,uniqueAgents:10000,waves:6,shards:120}}});return{schema:'heavenzfire.swarm-lifecycle-evidence.v1',status:'PASS',reason:null,sourceCommitSha:head,proof,proofSha256:swarmSha256(Buffer.from(swarmCanonical(proof))),metric:metricFrom(proof)};}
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
 const payload={schema:'heavenzfire.local-green-receipt.v1',commit,tree,environment,testGroups,inferenceEvidence:structuredClone(overrides.inferenceEvidence||inferenceEvidence),hostedInferenceStatus:overrides.hostedInferenceStatus||((overrides.inferenceEvidence||inferenceEvidence).reason==='LIVE_INFERENCE_PROBE_GAP'?'GAP':((overrides.inferenceEvidence||inferenceEvidence).status==='PASS'?'PASS':'GAP')),zdhEvidenceStatus:overrides.zdhEvidenceStatus||'HOLD',testedHead:overrides.testedHead||commit,swarmLifecycleEvidence:structuredClone(overrides.swarmLifecycleEvidence||makeSwarmEvidence(overrides.sourceHead||overrides.testedHead||commit)),envelope};
 if(overrides.bindingCommit)payload.bindingCommit=overrides.bindingCommit;
 if(overrides.sourceHead)payload.sourceHead=overrides.sourceHead;
 if(overrides.zdhEvidence)payload.zdhEvidence=structuredClone(overrides.zdhEvidence);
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

test('signed receipt binds lifecycle evidence to testedHead distinct from merge commit',()=>{const testedHead='c'.repeat(40);const r=signed({testedHead});assert.equal(r.payload.commit,commit);assert.equal(r.payload.testedHead,testedHead);assert.equal(check(r,commit).ok,true);});

test('legacy Green receipt without bound ZDH evidence cannot be production eligible',()=>{const r=check(signed());assert.equal(r.ok,true);assert.equal(r.productionEligible,false);assert.equal(r.zdhEvidenceVerified,false);assert.equal(r.readiness,'HOLD');});

test('LIVE_INFERENCE_PROBE_GAP remains distinguished while bound ZDH PASS plus lifecycle PASS permits production eligibility',()=>{
 const root=path.resolve(__dirname,'../..'),manifest=JSON.parse(fs.readFileSync(path.join(root,'production-freeze/manifest.json'),'utf8'));
 const bindingCommit=execFileSync('git',['log','-1','--format=%H','--','production-freeze/manifest.json'],{cwd:root,encoding:'utf8'}).trim();
 const sourceHead=manifest.evidence.zdhLiveInferenceReceipt.sourceHead;
 const zdh=inspectBoundZdhEvidence(path.join(root,'production-freeze/evidence/zdh-live-inference-receipt.v1.json'),path.join(root,'production-freeze/manifest.json'),bindingCommit,bindingCommit);
 const gap=evaluateLiveInferenceReceipt(makeGapReceipt(),commit,tree),gs=gates.map(g=>({...g}));
 gs[1]={name:'inferenceThroughput',status:'pass',metric:zdh.derivedTokensPerSecond};
 const lifecycle=makeSwarmEvidence(sourceHead);
 const r=check(signed({gates:gs,inferenceEvidence:gap,bindingCommit,sourceHead,testedHead:bindingCommit,zdhEvidence:zdh,zdhEvidenceStatus:'PASS',swarmLifecycleEvidence:lifecycle}));
 assert.equal(r.ok,true);assert.equal(r.hostedInferenceStatus,'GAP');assert.equal(r.zdhEvidenceVerified,true);assert.equal(r.lifecycleEvidenceVerified,true);
 assert.deepEqual(r.gapGates,[]);assert.equal(r.productionEligible,true);assert.equal(r.readiness,'PASS');assert.equal(r.reason,null);
});
test('hosted GAP cannot override a missing ZDH binding or lifecycle proof',()=>{
 const gap=evaluateLiveInferenceReceipt(makeGapReceipt(),commit,tree),gs=gates.map(g=>({...g}));gs[1]={name:'inferenceThroughput',status:'pass',metric:10};
 const r=check(signed({gates:gs,inferenceEvidence:gap}));assert.equal(r.ok,true);assert.equal(r.hostedInferenceStatus,'GAP');assert.equal(r.productionEligible,false);assert.equal(r.readiness,'HOLD');assert.equal(r.reason,'production_evidence_incomplete');
});
test('tampered hosted status is rejected even when payload is re-signed',()=>{const r=signed();r.payload.hostedInferenceStatus='GAP';r.signature=crypto.sign(null,Buffer.from(canonical(r.payload)),pair.privateKey).toString('base64');assert.equal(check(r).reason,'inference_evidence_gate_mismatch');});
test('tampered ZDH status cannot claim PASS without bound ZDH evidence',()=>{const r=signed();r.payload.zdhEvidenceStatus='PASS';r.signature=crypto.sign(null,Buffer.from(canonical(r.payload)),pair.privateKey).toString('base64');assert.equal(check(r).reason,'inference_evidence_gate_mismatch');});
