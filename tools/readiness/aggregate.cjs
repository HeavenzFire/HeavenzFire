'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const BASE='337ff7170d734e3a5efe65bc253ea62022d145a2';
const PINS=[
['tools/swarm/distributed-agent-proof.attestation.json','4b8f01e2d54a8a8ab64f653a533b35fee0a37250'],
['tools/swarm/distributed-scale-proof.json','5e066703931995b80b95c2d9bc484ecae175582e'],
['tools/swarm/proofs/distributed-scale-ramp-20261229.json','9cb031672d70cc3a39597e9a234209d12a2b7375'],
['tools/swarm/proofs/orchestrator-forked-pool-256x10k-20261229.json','ecd5364d6847a4222f2ee9e5f6c47bcb33c845fb'],
['artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof.json','0e148f1063833cfc1d3eb4474eec6d3e1063ed2a'],
['artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof-public-key.pem','5186ede902cc24b47608916de2b5e2c52f7bf314'],
['artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof.sig','bff04727a3860e863f39df7ecc3ce29f9d61a785'],
['tools/swarm/proofs/slim-worker-256x10k-20261229/proof.json','9cad579b1122676f64bc93e319ff8e5173cbaa57'],
['tools/swarm/proofs/slim-worker-256x10k-20261229/proof-public-key.pem','b10b49205dcbf9f0f2e50caec1434ec85bfb0929'],
['tools/swarm/proofs/slim-worker-256x10k-20261229/proof.sig','3aadc0f5d22a76c5fb85576eeac7d1580d0c991e'],
['tools/swarm/proofs/ollama-sampled-inference-20261229/proof.json','69c8808cbe63fd9c8d96ccde374a9a29d5617579'],
['tools/swarm/proofs/ollama-sampled-inference-20261229/proof-public-key.pem','ac3ee3a5c4513ec4e73838f64b005133815ef897'],
['tools/swarm/proofs/ollama-sampled-inference-20261229/proof.sig','12d4f1c4c59601e5bc954af6b1f83a7e00039ef8'],
['UnifiedField/LocalOrchestrator/proofs/independent-crash-restart/proof.json','966ea6bbc173387ded66783c8fc6bf6446244b23']
];
const bytes=(r,p)=>fs.readFileSync(path.join(r,p)),json=(r,p)=>JSON.parse(bytes(r,p).toString('utf8'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const blob=b=>crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob '+b.length+'\0'),b])).digest('hex');
function verify(r,p,k,s){const b=bytes(r,p);return crypto.verify(null,b,crypto.createPublicKey(bytes(r,k)),Buffer.from(bytes(r,s).toString().trim(),'base64'));}
function aggregate(root){
 const pins=PINS.map(([p,want])=>({path:p,expected:want,actual:blob(bytes(root,p))}));
 const d=json(root,'tools/swarm/distributed-agent-proof.attestation.json'),sc=json(root,'tools/swarm/distributed-scale-proof.json'),r=json(root,'tools/swarm/proofs/distributed-scale-ramp-20261229.json'),pool=json(root,'tools/swarm/proofs/orchestrator-forked-pool-256x10k-20261229.json'),failure=json(root,'artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof.json'),slim=json(root,'tools/swarm/proofs/slim-worker-256x10k-20261229/proof.json'),inf=json(root,'tools/swarm/proofs/ollama-sampled-inference-20261229/proof.json'),cr=json(root,'UnifiedField/LocalOrchestrator/proofs/independent-crash-restart/proof.json');
 const sigs={pr683:verify(root,'artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof.json','artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof-public-key.pem','artifacts/launch-10k-sandbox-proof-2026-12-29/failure-proof.sig'),pr684:verify(root,'tools/swarm/proofs/slim-worker-256x10k-20261229/proof.json','tools/swarm/proofs/slim-worker-256x10k-20261229/proof-public-key.pem','tools/swarm/proofs/slim-worker-256x10k-20261229/proof.sig'),pr685:verify(root,'tools/swarm/proofs/ollama-sampled-inference-20261229/proof.json','tools/swarm/proofs/ollama-sampled-inference-20261229/proof-public-key.pem','tools/swarm/proofs/ollama-sampled-inference-20261229/proof.sig')};
 const host=json(root,'tools/readiness/hosted-runs.json'),sup=json(root,'tools/readiness/supervisor-validation.json'),run=id=>host.runs.find(x=>x.id===id)||{},ok=x=>x.status==='completed'&&x.conclusion==='success';
 const pinOk=pins.every(x=>x.expected===x.actual),shape=d.completedLogicalDots===10000&&d.uniqueReceiptDots===10000&&sc.stages.length===3&&sc.stages.every(x=>x.logicalDotsCompleted===10000)&&r.maxVerifiedTargetConcurrency===256&&pool.integratedOrchestratorEntrypointVerified===false&&failure.measured.completed<failure.invocation.dots&&slim.metrics.completed===10000&&slim.metrics.verifiedReceipts===10000&&inf.inference.inferenceEvents===0&&cr.classification==='independent-equivalent-sandbox-reproduction-not-production-entrypoint';
 const integrity=pinOk&&shape&&Object.values(sigs).every(Boolean);
 const runner=run(52583352747),launch=run(52527517835),cascade=run(52151447337),exact=run(52600923112),inferenceMesh=run(52600923071),currentHead=host.currentHead||BASE;
 const gates=[
 {name:'proof-integrity',status:integrity?'PASS':'INVALID',pinsValid:pinOk,signatures:sigs},
 {name:'supervisor-startup',status:sup.nodeTestsPassed===5&&sup.nodeTestsFailed===0&&sup.syntaxChecksPassed===2?'PASS':'HOLD',skipped:sup.skipped},
 {name:'hosted-runner',status:ok(runner)&&runner.attestationVerified===true?'PASS':'HOLD',run:52583352747},
 {name:'sampled-inference',status:inf.inference.available===true&&inf.inference.inferenceEvents>0?'PASS':'HOLD',events:inf.inference.inferenceEvents,qualification:'Current signed launch receipt records zero inference events; InferenceMesh hosted probe is pending'},
 {name:'hosted-launch-10k',status:ok(launch)&&launch.signedProofVerified===true?'PASS':'HOLD',run:52527517835,head:launch.head_sha,artifact:launch.artifact&&launch.artifact.id,qualification:'PASS is bound to the historical hosted commit only'},
 {name:'hosted-launch-10k-current-head',status:ok(launch)&&launch.signedProofVerified===true&&launch.head_sha===currentHead?'PASS':'HOLD',run:52527517835,proofHead:launch.head_sha,currentHead},
 {name:'inference-mesh-hosted',status:ok(inferenceMesh)&&inferenceMesh.attestationVerified===true?'PASS':'HOLD',run:52600923071,head:inferenceMesh.head_sha},
 {name:'dots-cascade',status:ok(cascade)?'PASS':'HOLD',run:52151447337,artifacts:cascade.artifacts,wave1:cascade.jobStatus,qualification:'70 artifacts retained; Wave 1 has 10/20 jobs successful and 10 queued'},
 {name:'exact-entrypoint-kill-restart',status:ok(exact)&&exact.attestationVerified===true?'PASS':'HOLD',run:52600923112,head:exact.head_sha},
 {name:'integrated-control-plane-api',status:'HOLD',qualification:'Production API launch proof must be collected from the integrated orchestrator entrypoint'},
 {name:'peer-orchestrator-failover',status:'HOLD',qualification:'PR695 is a separate sandbox proof; production peer failover remains unverified'},
 {name:'production-chaos-guards',status:'HOLD',qualification:'PR697 is a separate sandbox proof; production entrypoint chaos coverage remains unverified'}
 ];
 const verdict=gates.some(x=>x.status==='INVALID')?'INVALID':gates.every(x=>x.status==='PASS')?'PASS':'HOLD';
 return {schema:'heavenzfire.production-readiness.v1',baseline:{repository:'HeavenzFire/HeavenzFire',commit:BASE,targetBranch:'hardbake/local-orchestrator-dots'},currentHeadAtCollection:currentHead,inferenceMeshPullRequest:host.inferenceMeshPullRequest||null,sourcePullRequests:Array.from({length:14},(_,n)=>677+n),pins,signatureChecks:sigs,hostedRuns:[runner,launch,cascade,exact,inferenceMesh],measured:{pr677Dots:d.completedLogicalDots,pr678Workers:sc.stages.map(x=>x.workerConcurrencyRequested),pr679Peak:r.maxVerifiedTargetConcurrency,pr683Dots:failure.measured.completed,pr684Dots:slim.metrics.completed,pr689Classification:cr.classification,pr685InferenceEvents:inf.inference.inferenceEvents},gates,verdict};
}
function signManifest(root,out){const m=aggregate(root),b=Buffer.from(JSON.stringify(m,null,2)+'\n'),kp=crypto.generateKeyPairSync('ed25519'),sig=crypto.sign(null,b,kp.privateKey),pub=kp.publicKey.export({type:'spki',format:'pem'}).toString();fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'readiness-manifest.json'),b);fs.writeFileSync(path.join(out,'readiness-manifest.sig'),sig.toString('base64')+'\n');fs.writeFileSync(path.join(out,'readiness-manifest-public-key.pem'),pub);if(!crypto.verify(null,b,crypto.createPublicKey(pub),sig))throw Error('signature_invalid');return {verdict:m.verdict,signatureVerified:true,sha256:sha(b)};}
if(require.main===module){try{const root=path.resolve(process.argv[2]||process.cwd()),out=path.resolve(process.argv[3]||'artifacts/production-readiness');process.stdout.write(JSON.stringify(signManifest(root,out),null,2)+'\n');}catch(e){process.stderr.write(String(e.message||e)+'\n');process.exitCode=2;}}
module.exports={aggregate,signManifest,blob,sha};
