'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
function sha256(value){return crypto.createHash('sha256').update(value).digest('hex');}
function canonical(value){if(Array.isArray(value))return'['+value.map(canonical).join(',')+']';if(value&&typeof value==='object')return'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';return JSON.stringify(value);}
function verifySignedDocument(document){if(!document||!document.signing||document.signing.algorithm!=='Ed25519')return false;const{signing,...body}=document;try{return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64'));}catch{return false;}}
function verifyLaunchArtifacts(receiptPath){
 const dir=path.dirname(receiptPath),payload=fs.readFileSync(receiptPath),signature=fs.readFileSync(path.join(dir,'receipt.sig'),'utf8').trim(),publicKey=fs.readFileSync(path.join(dir,'receipt-public-key.pem'),'utf8');
 let summarySignatureVerified=false;try{summarySignatureVerified=crypto.verify(null,payload,publicKey,Buffer.from(signature,'base64'));}catch{}
 const lines=fs.readFileSync(path.join(dir,'worker-receipts.jsonl'),'utf8').split(/\r?\n/).filter(Boolean);let verifiedWorkerReceiptCount=0;
 for(const line of lines){try{const receipt=JSON.parse(line),{signature:workerSignature,publicKey:workerKey,...body}=receipt;if(typeof workerSignature!=='string'||typeof workerKey!=='string')continue;const key=crypto.createPublicKey({key:Buffer.from(workerKey,'base64'),type:'spki',format:'der'});if(crypto.verify(null,Buffer.from(JSON.stringify(body)),key,Buffer.from(workerSignature,'base64')))verifiedWorkerReceiptCount++;}catch{}}
 return{summarySignatureVerified,workerReceiptsVerified:lines.length===10000&&verifiedWorkerReceiptCount===10000,workerReceiptCount:lines.length,verifiedWorkerReceiptCount};
}
function evaluate({headSha,gitHead,gitTree,launch,inference,cascade}){
 const commitBinding=/^[0-9a-f]{40}$/.test(headSha||'')&&headSha===gitHead&&/^[0-9a-f]{40}$/.test(gitTree||'');
 const lm=launch&&launch.metrics||{},ls=launch&&launch.verification||{};
 const launchPass=!!launch&&launch.schema==='heavenzfire.forked-dot-entrypoint-receipt.v1'&&launch.executionKind==='forked-os-process-dots-no-model-inference'&&launch.invocation&&launch.invocation.workers===256&&launch.invocation.dots===10000&&lm.completed===10000&&lm.uniqueReceipts===10000&&lm.verifiedReceipts===10000&&lm.exactlyOnce===true&&lm.distinctPids>=256&&lm.peakLiveWorkers>=256&&ls.summarySignatureVerified===true&&ls.workerReceiptsVerified===true&&ls.workerReceiptCount===10000&&ls.verifiedWorkerReceiptCount===10000;
 const killRestart=lm.killCount===128&&lm.recoveries===128&&lm.errors===0&&lm.staleResultMessages===0;
 const inferenceSignature=verifySignedDocument(inference);
 const inferencePass=!!inference&&inference.schema==='heavenzfire.live-inference-throughput.v1'&&inference.status==='PASS'&&inference.sourceCommitSha===gitHead&&inference.sourceTreeSha===gitTree&&inference.liveInferenceCount===1&&inference.suppliedResultCount===0&&inference.source==='local-engine'&&typeof inference.modelId==='string'&&!!inference.modelId.trim()&&Number.isFinite(inference.latencyMs)&&inference.latencyMs>0&&inference.requestLatencyMs>0&&inference.tokenCount===100&&inference.requestedTokenCount===100&&Number.isFinite(inference.tokensPerSecond)&&inference.tokensPerSecond>0&&/^[a-f0-9]{64}$/.test(inference.inputSha256||'')&&/^[a-f0-9]{64}$/.test(inference.outputSha256||'')&&inferenceSignature;
 const cascadePass=!!cascade&&cascade.schema==='heavenzfire.cascade-proof.v1'&&cascade.commitSha===gitHead&&cascade.agentsCompleted===10000&&cascade.uniqueAgents===10000&&cascade.waves===6&&cascade.shards===120&&cascade.allCompleted===true&&verifySignedDocument(cascade);
 const evidenceSignatures=ls.summarySignatureVerified===true&&ls.workerReceiptsVerified===true&&inferenceSignature&&verifySignedDocument(cascade);
 const swarmLifecycle=launchPass&&killRestart&&cascadePass&&commitBinding&&ls.summarySignatureVerified===true&&ls.workerReceiptsVerified===true&&verifySignedDocument(cascade);
 const gates={launch:launchPass,killRestart,inferenceThroughput:inferencePass,cascade:cascadePass,commitBinding,swarmLifecycle,signature:evidenceSignatures};
 return{gates,readiness:Object.values(gates).every(Boolean)?'PASS':'HOLD',inferenceGap:!!inference&&inference.status==='GAP'&&inference.liveInferenceCount===0&&inference.suppliedResultCount===0};
}
function signEnvelope(unsigned){const{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519'),payload=Buffer.from(canonical(unsigned)),signature=crypto.sign(null,payload,privateKey).toString('base64'),publicKeyPem=publicKey.export({type:'spki',format:'pem'}).toString(),verified=crypto.verify(null,payload,publicKey,Buffer.from(signature,'base64'));return{...unsigned,signing:{algorithm:'Ed25519',publicKey:publicKeyPem,signature,verified}};}
function main(){
 const root=path.resolve(process.env.GITHUB_WORKSPACE||process.cwd()),out=path.resolve(process.env.HF_HEAD_PROOF_DIR||path.join(root,'artifacts','head-proof')),headSha=process.env.GITHUB_SHA||'',gitHead=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),gitTree=execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim();
 const launchPath=path.join(process.env.HF_LAUNCH_PROOF_DIR||path.join(root,'artifacts','launch-10k'),'receipt.json'),inferencePath=path.resolve(process.env.HF_LIVE_INFERENCE_RECEIPT_FILE||path.join(out,'inference-receipt.json'));
 const launch=JSON.parse(fs.readFileSync(launchPath,'utf8'));launch.verification=verifyLaunchArtifacts(launchPath);
 const inference=JSON.parse(fs.readFileSync(inferencePath,'utf8')),cascadePath=path.resolve(process.env.HF_CASCADE_PROOF_FILE||path.join(root,'artifacts','cascade-proof.json')),cascade=JSON.parse(fs.readFileSync(cascadePath,'utf8'));
 const evaluated=evaluate({headSha,gitHead,gitTree,launch,inference,cascade});
 const unsigned={schema:'heavenzfire.head-proof-envelope.v1',commitSha:gitHead,generatedAt:new Date().toISOString(),readiness:evaluated.readiness,gates:evaluated.gates,evidence:{
  launch:{receiptSha256:sha256(fs.readFileSync(launchPath)),metrics:launch.metrics,verification:launch.verification},
  inference:{receiptSha256:sha256(fs.readFileSync(inferencePath)),status:inference.status,liveInferenceCount:inference.liveInferenceCount,suppliedResultCount:inference.suppliedResultCount,source:inference.source,modelId:inference.modelId,latencyMs:inference.latencyMs,tokenCount:inference.tokenCount,tokensPerSecond:inference.tokensPerSecond,modelAvailable:inference.modelAvailable,failClosed:inference.failClosed},
  cascade:{proofSha256:sha256(fs.readFileSync(cascadePath)),agentsCompleted:cascade.agentsCompleted,uniqueAgents:cascade.uniqueAgents,waves:cascade.waves,shards:cascade.shards},
  requestedHeadSha:headSha
 }};
 const envelope=signEnvelope(unsigned);if(!verifySignedDocument(envelope))throw new Error('head_proof_envelope_signature_invalid');
 fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'head-proof-envelope.json'),JSON.stringify(envelope,null,2)+'\n',{mode:0o600});
 process.stdout.write(JSON.stringify({readiness:envelope.readiness,commitSha:envelope.commitSha,gates:envelope.gates,inferenceGap:evaluated.inferenceGap,artifact:path.join(out,'head-proof-envelope.json')})+'\n');
 if(envelope.readiness!=='PASS')process.exitCode=2;
}
if(require.main===module){try{main();}catch(error){process.stderr.write(String(error&&error.message||error)+'\n');process.exitCode=1;}}
module.exports={evaluate,signEnvelope,verifySignedDocument,verifyLaunchArtifacts,canonical};
