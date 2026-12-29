#!/usr/bin/env node
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT=process.cwd();
export const ARMS=['uptime-fleet','proof-site','validation-shards','quality-gate','pbpk-diagnostic','ledger-selftest'];
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
export function readArmResults(dir){return fs.readdirSync(dir).filter(name=>ARMS.some(arm=>name===`arm-${arm}.json`)).map(name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')));}
export function makeLedger(entries){let prev='0'.repeat(64);return entries.map((entry,i)=>{const body={sequence:i+1,previous_hash:prev,entry};const record_hash=hash(JSON.stringify(body));prev=record_hash;return {...body,record_hash};});}
export function verifyLedger(rows){let prev='0'.repeat(64);for(let i=0;i<rows.length;i++){const {sequence,previous_hash,entry,record_hash}=rows[i];if(sequence!==i+1||previous_hash!==prev)return false;if(hash(JSON.stringify({sequence,previous_hash,entry}))!==record_hash)return false;prev=record_hash;}return true;}
function execute(command,args){const r=spawnSync(command,args,{cwd:ROOT,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});const stdout=String(r.stdout||''),stderr=String(r.stderr||'');const m=stdout.match(/# tests (\d+)[\s\S]*?# pass (\d+)[\s\S]*?# fail (\d+)/)||stdout.match(/PBPK_CI_SUMMARY total=(\d+) passed=(\d+) failed=(\d+)/);return {command:[command,...args],exitCode:Number.isSafeInteger(r.status)&&r.status>=0?r.status:1,ok:r.status===0&&!r.error,timedOut:Boolean(r.error&&r.error.code==='ETIMEDOUT'),tests:m?{total:+m[1],passed:+m[2],failed:+m[3]}:null,stdout:stdout.slice(-16000),stderr:stderr.slice(-4000)};}
function save(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');}
function provenance(){
 const attempt=Number(process.env.GITHUB_RUN_ATTEMPT||1);
 return {
  repository:process.env.GITHUB_REPOSITORY||'local',
  ref:process.env.GITHUB_REF||'local',
  branch:process.env.GITHUB_REF_NAME||'local',
  commit:process.env.GITHUB_SHA||'unknown',
  runId:process.env.GITHUB_RUN_ID||'local',
  runAttempt:Number.isSafeInteger(attempt)&&attempt>0?attempt:1,
  workflow:process.env.GITHUB_WORKFLOW||'local',
  job:process.env.GITHUB_JOB||'local'
 };
}
function validateArmResult(result){
 if(!result||result.schema!=='heavenzfire.dots.service-arm-result.v1')throw new Error('arm_result_schema_invalid');
 if(!ARMS.includes(result.arm))throw new Error('arm_result_unknown_arm');
 if(!['PASS','FAIL','ABSTAIN'].includes(result.status))throw new Error('arm_result_status_invalid');
 if(!Array.isArray(result.checks)||result.checks.length===0)throw new Error('arm_result_checks_missing');
 for(const check of result.checks){
  if(!check||typeof check.ok!=='boolean'||!Array.isArray(check.command)||check.command.length===0||check.command.some(x=>typeof x!=='string'))throw new Error('arm_result_check_invalid');
  if(!Number.isSafeInteger(check.exitCode)||check.exitCode<0||check.ok!==(check.exitCode===0))throw new Error('arm_result_check_exit_code_mismatch');
 }
 const t=result.tests;
 if(!t||!Number.isSafeInteger(t.total)||!Number.isSafeInteger(t.passed)||!Number.isSafeInteger(t.failed)||t.total<0||t.passed<0||t.failed<0||t.total!==t.passed+t.failed)throw new Error('arm_result_test_counts_invalid');
 const failedCheck=result.checks.some(check=>check.ok===false);
 if(result.status==='PASS'&&(failedCheck||t.failed!==0))throw new Error('arm_result_pass_contradicts_evidence');
 if(result.status==='FAIL'&&!failedCheck&&t.failed===0)throw new Error('arm_result_fail_without_failure_evidence');
 if(result.status==='ABSTAIN'&&!(result.detail&&typeof result.detail.reason==='string'&&result.detail.reason.trim()))throw new Error('arm_result_abstain_reason_missing');
 const p=result.provenance;
 if(!p||!['repository','ref','branch','commit','runId','runAttempt','workflow','job'].every(k=>p[k]!==undefined&&p[k]!==null&&String(p[k]).length>0))throw new Error('arm_result_provenance_missing');
 if(!Number.isSafeInteger(p.runAttempt)||p.runAttempt<1)throw new Error('arm_result_provenance_attempt_invalid');
 if(typeof result.model_inference!=='boolean')throw new Error('arm_result_inference_evidence_invalid');
 const inferenceCount=result.real_inference_count===undefined&&!result.model_inference?0:result.real_inference_count;
 const inferenceModel=result.model===undefined&&!result.model_inference?null:result.model;
 if(!Number.isSafeInteger(inferenceCount)||inferenceCount<0)throw new Error('arm_result_inference_evidence_invalid');
 if(result.model_inference?(inferenceCount!==2||inferenceModel!=='qwen2.5:0.5b'):(inferenceCount!==0||inferenceModel!==null))throw new Error('arm_result_inference_evidence_mismatch');
 return result;
}

export function validateBrainEvidence(arm,root=ROOT){
 const workerId=`dots-arm-${arm}`;
 const brainPath=path.join(root,`arm-${arm}-brain.json`);
 const ledgerPath=path.join(root,`dots-arm-${arm}-inference.jsonl`);
 try{
  const brain=JSON.parse(fs.readFileSync(brainPath,'utf8'));
  const lines=fs.readFileSync(ledgerPath,'utf8').split(String.fromCharCode(10)).filter(Boolean);
  if(brain.arm!==arm||brain.worker_id!==workerId||brain.model!=='qwen2.5:0.5b'||brain.real_inferences!==2||lines.length!==2)return null;
  const records=lines.map(line=>JSON.parse(line));
  const phases=['initial','refinement'];
  for(let i=0;i<records.length;i++){
   const r=records[i];
   if(r.worker_id!==workerId||r.model!==brain.model||r.phase!==phases[i])return null;
   if(typeof r.timestamp!=='string'||!Number.isFinite(Date.parse(r.timestamp)))return null;
   if(!/^[a-f0-9]{64}$/.test(r.prompt_sha256||'')||!/^[a-f0-9]{64}$/.test(r.response_sha256||''))return null;
   if(!Number.isSafeInteger(r.prompt_length)||r.prompt_length<1||!Number.isSafeInteger(r.response_length)||r.response_length<1)return null;
   if(!Number.isFinite(r.latency_ms)||r.latency_ms<=0||!Number.isSafeInteger(r.eval_count)||r.eval_count<1||!Number.isSafeInteger(r.eval_duration_ns)||r.eval_duration_ns<1)return null;
   const measuredRate=r.eval_count/(r.eval_duration_ns/1000000000);
   if(!Number.isFinite(r.tokens_per_second)||r.tokens_per_second<=0||Math.abs(r.tokens_per_second-measuredRate)>0.0051)return null;
   const summary=brain[phases[i]];
   if(!summary||['timestamp','worker_id','model','phase','prompt_sha256','prompt_length','response_sha256','response_length','latency_ms','eval_count','eval_duration_ns','tokens_per_second'].some(k=>summary[k]!==r[k]))return null;
  }
  if(Date.parse(records[0].timestamp)>=Date.parse(records[1].timestamp))return null;
  if(records[0].prompt_sha256===records[1].prompt_sha256)return null;
  return brain;
 }catch{return null;}
}
export function executeArm(arm){
 const checks=[];let status='PASS',detail={};
 if(arm==='uptime-fleet'){checks.push(execute('node',['--check','ops/uptime100/fleet.mjs']),execute('node',['--test','ops/uptime100/fleet.test.mjs']));detail={scope:'Uptime100 syntax and regression suite; expected topology 8 archetypes x 13 replicas = 104.'};}
 else if(arm==='proof-site'){checks.push(execute('node',['--test','.github/workflows/pages.test.cjs']));const files=['UnifiedField/AgentHive/online/index.html','UnifiedField/AgentHive/online/proof.html','UnifiedField/AgentHive/online/swarm16.mjs'];const present=files.filter(f=>fs.existsSync(path.join(ROOT,f)));checks.push({command:['filesystem',...files],ok:present.length===files.length,exitCode:present.length===files.length?0:1,filesPresent:present.length,filesRequired:files.length});detail={scope:'Pages boundary tests and source-file presence only; no deploy or network access.',filesPresent:present};}
 else if(arm==='validation-shards'){checks.push(execute('node',['--test','UnifiedField/QuantumLab/sixteen-role-orchestrator.test.cjs','UnifiedField/QuantumLab/semantic-review.test.cjs','UnifiedField/QuantumLab/deterministic-agent-fleet.test.cjs','UnifiedField/QuantumLab/tasker-queue-invoke.test.cjs']));detail={scope:'Four deterministic regression suites; no model inference, queue dispatch, remote backend, or live worker.'};}
 else if(arm==='quality-gate'){checks.push(execute('node',['--test','UnifiedField/QuantumLab/sixteen-role-orchestrator.test.cjs']));status='ABSTAIN';detail={historicalEvidenceClass:'historical_reference_not_current_execution',historicalRuns:[{runId:51548409376,model:'qwen2.5:1.5b',maxTokens:512,completed:2,reviewRequired:2,blocked:12,failed:0,unitTestsPassed:22,unitTestsFailed:0},{runId:51548822899,model:'qwen2.5:1.5b',maxTokens:512,completed:2,reviewRequired:2,blocked:12,failed:0,unitTestsPassed:22,unitTestsFailed:0}],decision:'ABSTAIN',reason:'This arm runs regression tests only; it does not execute the 16-role model DAG. Historical model-run outcomes are references, not current-run evidence.'};checks.push({command:['quality-gate','historical-evidence-classification'],ok:true,exitCode:0});}
 else if(arm==='pbpk-diagnostic'){checks.push(execute('python3',['ci/run_pbpk_ci.py']));status=checks[0].ok?'ABSTAIN':'FAIL';detail={currentSuite:'ci/run_pbpk_ci.py',historicalEvidenceClass:'historical_reference_not_current_execution',historicalRunId:51548820326,historicalHeadSha:'2b696f669710a0233e901f1fa50734683491ae81',historicalConclusion:'failure',historicalCause:'UNKNOWN',reason:'This diagnostic run does not certify the PBPK suite as a product capability; historical run metadata was insufficient to attribute its failure.'};checks.push({command:['pbpk','historical-run-metadata-classification'],ok:true,exitCode:0});}
 else if(arm==='ledger-selftest'){const rows=makeLedger([{arm:'a',status:'PASS'},{arm:'b',status:'ABSTAIN'},{arm:'c',status:'PASS'}]);const good=verifyLedger(rows);const bad=rows.map(x=>({...x}));bad[1].entry={arm:'b',status:'PASS'};const detects=!verifyLedger(bad);checks.push({command:['ledger','chain-and-tamper-selftest'],ok:good&&detects,exitCode:good&&detects?0:1,records:rows.length,tamperDetected:detects});detail={scope:'SHA-256 chained records, sequence/link verification, tamper detection.'};}
 else throw new Error('Unknown arm '+arm);
 if(checks.some(c=>!c.ok))status='FAIL';
 const tests=checks.reduce((a,c)=>c.tests?{total:a.total+c.tests.total,passed:a.passed+c.tests.passed,failed:a.failed+c.tests.failed}:a,{total:0,passed:0,failed:0});
 const inference=validateBrainEvidence(arm);
 return {schema:'heavenzfire.dots.service-arm-result.v1',arm,status,completed_at:new Date().toISOString(),worker_kind:'bounded_validation_arm',execution_mode:'ephemeral_ci_job',model_inference:Boolean(inference),real_inference_count:inference?.real_inferences||0,model:inference?.model||null,runner:process.env.RUNNER_NAME||'local',persistence:'ephemeral job; evidence retained as workflow artifacts',provenance:provenance(),checks,tests,detail};
}
export function aggregateResults(results){
 if(!Array.isArray(results))throw new Error('Service-arm results must be an array');
 const byArm=new Map();
 for(const raw of results){
  const result=validateArmResult(raw);
  if(byArm.has(result.arm))throw new Error('Duplicate service-arm result: '+result.arm);
  byArm.set(result.arm,result);
 }
 const available=ARMS.map(arm=>byArm.get(arm)).filter(Boolean);
 const identityKeys=['repository','ref','branch','commit','runId','runAttempt','workflow'];
 const first=available[0]?.provenance||provenance();
 for(const result of available){
  for(const key of identityKeys){
   if(result.provenance[key]!==first[key])throw new Error('Service-arm provenance mismatch: '+key);
  }
 }
 const expected=provenance();
 for(const key of ['repository','ref','branch','commit','runId','runAttempt','workflow']){
  if(expected[key]!=='local'&&expected[key]!=='unknown'&&first[key]!==expected[key])throw new Error('Service-arm provenance does not match aggregator: '+key);
 }
 const missing=ARMS.filter(arm=>!byArm.has(arm));
 const ordered=ARMS.map(arm=>byArm.get(arm)||{
  arm,status:'ABSTAIN',missing:true,completed_at:null,
  tests:{total:0,passed:0,failed:0},
  detail:{reason:'missing_arm_result_artifact'},
  worker_kind:'not_executed',execution_mode:'not_executed',model_inference:false,
  provenance:first
 });
 const counts=Object.fromEntries(['PASS','FAIL','ABSTAIN'].map(s=>[s,ordered.filter(x=>x.status===s).length]));
 const overall_status=counts.FAIL?'FAIL':(counts.ABSTAIN||missing.length)?'ABSTAIN':'PASS';
 const entries=ordered.map(x=>x.missing
  ? {arm:x.arm,status:'ABSTAIN',missing:true,reason:'missing_arm_result_artifact',completed_at:null,result_sha256:null,tests:x.tests,provenance:first}
  : {arm:x.arm,status:x.status,completed_at:x.completed_at,result_sha256:hash(JSON.stringify(x)),tests:x.tests,provenance:x.provenance});
 const ledger=makeLedger(entries);
 if(!verifyLedger(ledger))throw new Error('Ledger verification failed');
 return {
  schema:'heavenzfire.dots.service-arms-ledger.v1',
  overall_status,
  branch:first.branch,
  commit:first.commit,
  run_id:first.runId,
  run_attempt:first.runAttempt,
  provenance:{repository:first.repository,ref:first.ref,branch:first.branch,commit:first.commit,runId:first.runId,runAttempt:first.runAttempt,workflow:first.workflow},
  arm_count:ordered.length,
  observed_arm_count:available.length,
  missing_arms:missing,
  counts,
  tests:ordered.reduce((a,x)=>({total:a.total+x.tests.total,passed:a.passed+x.tests.passed,failed:a.failed+x.tests.failed}),{total:0,passed:0,failed:0}),
  ledger_verified:true,
  final_record_hash:ledger.at(-1).record_hash,
   measured_real_inference_count:ordered.reduce((sum,x)=>sum+(Number.isSafeInteger(x.real_inference_count)?x.real_inference_count:0),0),
  arms:ordered.map(x=>({arm:x.arm,status:x.status,missing:Boolean(x.missing),worker_kind:x.worker_kind,execution_mode:x.execution_mode,model_inference:x.model_inference,tests:x.tests,detail:x.detail})),
  ledger
 };
}
function main(){const a=process.argv.slice(2),i=a.indexOf('--arm'),j=a.indexOf('--aggregate'),o=a.indexOf('--out');if(i>=0){const arm=a[i+1],file=a[o+1];if(!ARMS.includes(arm)||!file)throw new Error('Usage: --arm <id> --out <file>');const result=executeArm(arm);save(file,result);const report={arm,status:result.status,tests:result.tests,output:file,decision:result.detail?.decision??null,reason:result.detail?.reason??null,cause:result.detail?.cause??null,historicalRunId:result.detail?.historicalRunId??result.detail?.runId??null,checks:result.checks.map(c=>({command:c.command,ok:c.ok,exitCode:c.exitCode}))};console.log(JSON.stringify(report));if(result.status==='FAIL')process.exitCode=1;return;}if(j>=0){const dir=a[j+1],file=a[o+1];if(!dir||!file)throw new Error('Usage: --aggregate <dir> --out <file>');const results=fs.existsSync(dir)?readArmResults(dir):[];const summary=aggregateResults(results);save(file,summary);fs.writeFileSync(file.replace(/\.json$/,'.jsonl'),summary.ledger.map(x=>JSON.stringify(x)).join('\n')+'\n');console.log(JSON.stringify({overall_status:summary.overall_status,arm_count:summary.arm_count,counts:summary.counts,tests:summary.tests,ledger_verified:summary.ledger_verified,final_record_hash:summary.final_record_hash,missing_arms:summary.missing_arms}));if(summary.overall_status==='FAIL')process.exitCode=1;return;}throw new Error('Specify --arm or --aggregate');}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
