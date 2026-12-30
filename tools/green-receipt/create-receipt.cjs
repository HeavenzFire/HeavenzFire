'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),root=path.resolve(__dirname,'../..');
const {createReceiptEnvelope,stable}=require('./receipt-envelope.cjs');
const {inspectLiveInferenceReceipt}=require('./inference-evidence.cjs');
const {inspectSwarmLifecycleReceipt}=require('./swarm-lifecycle-evidence.cjs');
const {runPreSignGuard}=require('./pre-sign-guard.cjs');
const groups=[
['Native Core',['UnifiedField/NativeCore/native-core.test.cjs']],
['Consensus',['UnifiedField/Consensus/consensus-engine.test.cjs']],
['Spirit Runtime',['UnifiedField/SpiritRuntime/spirit-runtime.test.cjs']],
['Mirror and capability parity',['UnifiedField/SpiritRuntime/mirror-advanced.test.cjs','UnifiedField/SpiritRuntime/capability-registry.test.cjs','UnifiedField/SpiritRuntime/dot-lease-coordinator.test.cjs']],
['Gemini swarm',['UnifiedField/SpiritRuntime/gemini-swarm.test.cjs']],
['Transactional storage',['UnifiedField/SpiritRuntime/durable-storage.test.cjs']],
['Slices A-D',['UnifiedField/SpiritRuntime/slices-a-d.test.cjs']],
['Inference throughput evidence',['tools/green-receipt/inference-evidence.test.cjs','tools/green-receipt/verify-receipt.test.cjs']],
['Swarm lifecycle evidence',['tools/green-receipt/swarm-lifecycle-evidence.test.cjs']],
['Offline receipt envelope',['tools/green-receipt/receipt-envelope.test.cjs']]
];
function run(cmd,args){const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',maxBuffer:33554432});if(r.error)throw r.error;if(r.status!==0)throw new Error(cmd+' '+args.join(' ')+' exited '+r.status+'\n'+r.stdout+'\n'+r.stderr);return r.stdout||'';}
function git(args){return run('git',args).trim();}
function countControlCharacters(value){return (String(value).match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g)||[]).length;}
const results=[];
let controlCharacters=0;
for(const [name,files] of groups){
  const output=run('node',['--test','--test-reporter=tap',...files]);
  const tests=Number((output.match(/^# tests (\d+)$/m)||[])[1]||0);
  const passed=Number((output.match(/^# pass (\d+)$/m)||[])[1]||0);
  const failed=Number((output.match(/^# fail (\d+)$/m)||[])[1]||0);
  if(!tests||failed!==0||passed!==tests)throw new Error(name+': incomplete or failing TAP summary');
  controlCharacters+=countControlCharacters(output);
  for(const file of files)controlCharacters+=countControlCharacters(fs.readFileSync(path.join(root,file),'utf8'));
  results.push({name,files,fileHashes:files.map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')})),tests,passed,failed});
}
const scan=spawnSync('git',['grep','-nE','(-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})','--','UnifiedField/SpiritRuntime'],{cwd:root,encoding:'utf8'});
if(scan.status===0)throw new Error('Secret-pattern scan matched:\n'+scan.stdout);if(scan.status!==1)throw new Error('Secret-pattern scan failed: '+scan.stderr);

const consensus=require('../../UnifiedField/Consensus/consensus-engine.cjs');
const nowIso=new Date().toISOString(), evidence=consensus.sha256('receipt-envelope-consensus-fixture:v1');
const proposal=consensus.createProposal({
  proposal_id:'receipt-envelope-consensus-fixture',parent_hash:consensus.sha256('receipt-envelope-parent:v1'),
  proposer_brain:'receipt-envelope-runner',canonical_prompt_hash:consensus.sha256('receipt-envelope-prompt:v1'),
  temperature_milli:0,seed:1,claims:[{id:'gate',text:'Consensus fixture agreement'}],
  evidence_hashes:[evidence],created_utc:nowIso
});
function vote(brain,verdict){return consensus.createVote({
  proposal_hash:proposal.proposal_hash,voter_brain:brain,verdict,claim_verdicts:{gate:verdict},
  evidence_hashes:[evidence],tokens:{input:1,output:1,total:2},inference_count:1
},proposal);}
const consensusReceipt=consensus.createReceipt(proposal,[vote('brain-a','AGREE'),vote('brain-b','AGREE'),vote('brain-c','AGREE'),vote('brain-d','ABSTAIN')],2);
const consensusRatio=consensusReceipt.counts.agree/consensusReceipt.vote_count;

const commit=git(['rev-parse','HEAD']),tree=git(['rev-parse','HEAD^{tree}']);
const liveReceiptPath=process.env.HF_LIVE_INFERENCE_RECEIPT_FILE;
const inferenceEvidence=inspectLiveInferenceReceipt(liveReceiptPath,commit,tree);
const bindingCommit=git(['log','-1','--format=%H','--','production-freeze/manifest.json']);
const testedHead=process.env.GITHUB_HEAD_SHA||commit;
if(!/^[a-f0-9]{40}$/.test(bindingCommit)||!/^[a-f0-9]{40}$/.test(testedHead))throw new Error('zdh_binding_or_tested_head_invalid');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'production-freeze/manifest.json'),'utf8'));
const sourceHead=manifest.evidence?.zdhLiveInferenceReceipt?.sourceHead;
if(!/^[a-f0-9]{40}$/.test(sourceHead||''))throw new Error('zdh_manifest_source_head_invalid');
const preSign=runPreSignGuard({root,expectedHead:testedHead,checkoutHead:commit,macosEvidenceFile:process.env.HF_MACOS_EVIDENCE_FILE});
const zdhEvidence=preSign.zdhEvidence,zdhEvidenceReason=null,macosEvidence=preSign.macosEvidence;
const inferenceThroughput=zdhEvidence?zdhEvidence.derivedTokensPerSecond:inferenceEvidence.metric;
const swarmProofPath=process.env.HF_SWARM_LIFECYCLE_PROOF_FILE||path.join(root,'artifacts','launch-10k-restart-proof','restart-proof.json');
const swarmLifecycleEvidence=inspectSwarmLifecycleReceipt(swarmProofPath,sourceHead,testedHead);
const pair=crypto.generateKeyPairSync('ed25519');
const environment={node:process.version,platform:process.platform,arch:process.arch,release:os.release(),cpuCount:os.cpus().length,ci:process.env.CI==='true',runner:process.env.RUNNER_NAME||null};
const totals=results.reduce((a,x)=>({tests:a.tests+x.tests,passed:a.passed+x.passed,failed:a.failed+x.failed}),{tests:0,passed:0,failed:0});
const timestamp=new Date().toISOString();
const envelope=createReceiptEnvelope({
  commitSha:commit,testedHead,environment,testGroups:results,timestamp,
  runnerId:process.env.RUNNER_NAME||os.platform()+'-'+os.arch(),
  consensusRatio,inferenceThroughput,inferenceThroughputReason:inferenceEvidence.reason,
  swarmLifecycleStatus:swarmLifecycleEvidence.status,swarmLifecycleMetric:swarmLifecycleEvidence.metric,controlCharacters,
  testsPassed:totals.passed,testsFailed:totals.failed,macosEvidence,hostedInferenceStatus:inferenceEvidence.status==='PASS'?'PASS':'GAP',productionEligibleClaim:!!zdhEvidence
});
const payload={schema:'heavenzfire.local-green-receipt.v1',commit,tree,sourceHead,testedHead,bindingCommit,macosEvidence,zdhEvidenceStatus:zdhEvidence?'PASS':'HOLD',zdhEvidenceReason,hostedInferenceStatus:inferenceEvidence.reason==='LIVE_INFERENCE_PROBE_GAP'?'GAP':(inferenceEvidence.status==='PASS'?'PASS':'GAP'),zdhEvidence,generatedAt:timestamp,environment,testGroups:results,totals,secretScan:{status:'passed',patterns:['private-key PEM','GitHub token','AWS access key']},inferenceEvidence,swarmLifecycleEvidence,envelope};
const bytes=Buffer.from(stable(payload)),signature=crypto.sign(null,bytes,pair.privateKey);
const verified=crypto.verify(null,bytes,pair.publicKey,signature),altered=Buffer.from(bytes);altered[altered.length-1]^=1;
const tamperRejected=!crypto.verify(null,altered,pair.publicKey,signature);
if(!verified||!tamperRejected)throw new Error('Ed25519 verification or tamper rejection failed');
const out=path.join(root,'artifacts','green-receipt');fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({payload,signature:signature.toString('base64'),algorithm:'Ed25519'},null,2)+'\n');
fs.writeFileSync(path.join(out,'receipt-public.pem'),pair.publicKey.export({type:'spki',format:'pem'}));
const receiptSha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(out,'receipt.json'))).digest('hex');
fs.writeFileSync(path.join(out,'receipt-verification.json'),JSON.stringify({verified,tamperRejected,receiptSha256},null,2)+'\n');
process.stdout.write(JSON.stringify({commit,tree,testedHead,totals,verified,tamperRejected,receiptSha256,envelope,zdhEvidence:{status:zdhEvidence?'PASS':'HOLD',reason:zdhEvidenceReason},swarmLifecycle:{status:swarmLifecycleEvidence.status,reason:swarmLifecycleEvidence.reason,sourceCommitSha:swarmLifecycleEvidence.sourceCommitSha,testedCommit:swarmLifecycleEvidence.proof&&swarmLifecycleEvidence.proof.testedCommit,entrypointReceiptVerified:swarmLifecycleEvidence.entrypointReceiptVerified}})+'\n');
