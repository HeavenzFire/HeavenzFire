// Final compound proof rerun marker.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLedger,verifyLedger,aggregateResults,readArmResults,ARMS,validateBrainEvidence} from './dots-service-arms.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workflow=fs.readFileSync(new URL('../.github/workflows/dots-service-arms.yml',import.meta.url),'utf8');

function fixture(overrides={}) {
 const provenance={repository:process.env.GITHUB_REPOSITORY||'local',ref:process.env.GITHUB_REF||'local',branch:process.env.GITHUB_REF_NAME||'local',commit:process.env.GITHUB_SHA||'unknown',runId:process.env.GITHUB_RUN_ID||'local',runAttempt:Number(process.env.GITHUB_RUN_ATTEMPT||1),workflow:process.env.GITHUB_WORKFLOW||'local',job:'arm'};
 return {
  schema:'heavenzfire.dots.service-arm-result.v1',
  arm:'uptime-fleet',status:'PASS',completed_at:'2026-12-26T00:00:00.000Z',
  worker_kind:'bounded_validation_arm',execution_mode:'ephemeral_ci_job',model_inference:false,
  runner:'ubuntu-latest',persistence:'ephemeral job; evidence retained as workflow artifacts',
  provenance,checks:[{command:['node','--check','file.mjs'],ok:true,exitCode:0}],
  tests:{total:2,passed:2,failed:0},detail:{scope:'bounded deterministic test'},
  ...overrides
 };
}
function allArms(statusOverrides={}) {
 return ARMS.map(arm=>fixture({
  arm,
  status:statusOverrides[arm]||'PASS',
  detail:statusOverrides[arm]==='ABSTAIN'?{reason:'not executed by design'}:{scope:'test'}
 }));
}


function brainFixture(arm='uptime-fleet'){
 const worker_id=`dots-arm-${arm}`,model='qwen2.5:0.5b';
 const make=(phase)=>({timestamp:phase==='initial'?'2026-12-29T00:00:00.000Z':'2026-12-29T00:00:01.000Z',worker_id,model,phase,prompt_sha256:(phase==='initial'?'a':'c').repeat(64),prompt_length:20,response_sha256:(phase==='initial'?'b':'d').repeat(64),response_length:30,latency_ms:100,eval_count:10,eval_duration_ns:500000000,tokens_per_second:20});
 const initial=make('initial'),refinement=make('refinement');
 return {brain:{arm,worker_id,model,real_inferences:2,initial,refinement},lines:[initial,refinement]};
}
test('brain inference credit requires matching arm, model, two phases, and ledger records',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dots-brain-proof-'));
 const nl=String.fromCharCode(10);
 try{
  const {brain,lines}=brainFixture();
  const brainPath=path.join(dir,'arm-uptime-fleet-brain.json');
  const ledgerPath=path.join(dir,'dots-arm-uptime-fleet-inference.jsonl');
  fs.writeFileSync(brainPath,JSON.stringify(brain));
  fs.writeFileSync(ledgerPath,lines.map(x=>JSON.stringify(x)).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir).real_inferences,2);
  const replay={...brain,refinement:{...brain.refinement,prompt_sha256:brain.initial.prompt_sha256}};
  fs.writeFileSync(brainPath,JSON.stringify(replay));
  fs.writeFileSync(ledgerPath,[replay.initial,replay.refinement].map(x=>JSON.stringify(x)).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  const sameInstant={...brain,refinement:{...brain.refinement,timestamp:brain.initial.timestamp}};
  fs.writeFileSync(brainPath,JSON.stringify(sameInstant));
  fs.writeFileSync(ledgerPath,[sameInstant.initial,sameInstant.refinement].map(x=>JSON.stringify(x)).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  const reversed={...brain,initial:{...brain.initial,timestamp:'2026-12-29T00:00:02.000Z'}};
  fs.writeFileSync(brainPath,JSON.stringify(reversed));
  fs.writeFileSync(ledgerPath,[reversed.initial,reversed.refinement].map(x=>JSON.stringify(x)).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  fs.writeFileSync(brainPath,JSON.stringify(brain));
  fs.writeFileSync(ledgerPath,lines.map(x=>JSON.stringify(x)).join(nl)+nl);
  const invalidRate={...brain,initial:{...brain.initial,tokens_per_second:null},refinement:{...brain.refinement,tokens_per_second:null}};
  fs.writeFileSync(brainPath,JSON.stringify(invalidRate));
  fs.writeFileSync(ledgerPath,lines.map(x=>JSON.stringify({...x,tokens_per_second:null})).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  const inflatedRate={...brain,initial:{...brain.initial,tokens_per_second:999}};
  fs.writeFileSync(brainPath,JSON.stringify(inflatedRate));
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  fs.writeFileSync(brainPath,JSON.stringify(brain));
  fs.writeFileSync(ledgerPath,lines.map(x=>JSON.stringify(x)).join(nl)+nl);
  fs.writeFileSync(brainPath,JSON.stringify({...brain,arm:'proof-site'}));
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  fs.writeFileSync(brainPath,JSON.stringify(brain));
  fs.writeFileSync(ledgerPath,[{...lines[1],phase:'initial'},lines[1]].map(x=>JSON.stringify(x)).join(nl)+nl);
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
  fs.writeFileSync(ledgerPath,lines.map(x=>JSON.stringify(x)).join(nl)+nl);
  fs.writeFileSync(brainPath,JSON.stringify({...brain,real_inferences:99}));
  assert.equal(validateBrainEvidence('uptime-fleet',dir),null);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('ledger links sequential records',()=>{const r=makeLedger([{v:1},{v:2},{v:3}]);assert.equal(r[0].previous_hash,'0'.repeat(64));assert.equal(r[1].previous_hash,r[0].record_hash);assert.equal(verifyLedger(r),true);});
test('ledger detects content tampering',()=>{const r=makeLedger([{v:'safe'}]);r[0].entry.v='changed';assert.equal(verifyLedger(r),false);});
test('ledger rejects reordered records',()=>{const r=makeLedger([{v:1},{v:2}]);assert.equal(verifyLedger([r[1],r[0]]),false);});
test('arm result loader excludes brain summaries without relaxing result validation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dots-arm-results-'));
 try{
  const rows=allArms();
  for(const row of rows)fs.writeFileSync(path.join(dir,`arm-${row.arm}.json`),JSON.stringify(row));
  fs.writeFileSync(path.join(dir,'arm-uptime-fleet-brain.json'),JSON.stringify({worker_id:'dots-arm-uptime-fleet'}));
  assert.equal(readArmResults(dir).length,ARMS.length);
  fs.writeFileSync(path.join(dir,'arm-uptime-fleet.json'),JSON.stringify({schema:'invalid'}));
  assert.throws(()=>aggregateResults(readArmResults(dir)),/schema_invalid/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('aggregate requires all six arms and preserves ABSTAIN as overall status',()=>{
 const rows=allArms({'quality-gate':'ABSTAIN','pbpk-diagnostic':'ABSTAIN'});
 const s=aggregateResults(rows);
 assert.equal(s.arm_count,6);
 assert.deepEqual(s.counts,{PASS:4,FAIL:0,ABSTAIN:2});
 assert.equal(s.overall_status,'ABSTAIN');
 assert.equal(s.ledger_verified,true);
 const partial=aggregateResults(rows.slice(1));
 assert.equal(partial.overall_status,'ABSTAIN');
 assert.deepEqual(partial.missing_arms,['uptime-fleet']);
 assert.equal(partial.counts.ABSTAIN,3);
});
test('aggregate rejects duplicate and unknown arm results',()=>{
 const rows=allArms();
 assert.throws(()=>aggregateResults([...rows.slice(0,5),rows[0]]),/Duplicate/);
 assert.throws(()=>aggregateResults([...rows.slice(0,5),fixture({arm:'not-a-worker'})]),/unknown_arm/);
});
test('aggregate rejects provenance drift between worker jobs',()=>{
 const rows=allArms();
 rows[3]={...rows[3],provenance:{...rows[3].provenance,commit:'b'.repeat(40)}};
 assert.throws(()=>aggregateResults(rows),/provenance mismatch/);
});
test('aggregate binds check success to a zero exit code and requires a command',()=>{
 const nonzeroSuccess=allArms();
 nonzeroSuccess[0]={...nonzeroSuccess[0],checks:[{command:['node','--test'],ok:true,exitCode:1}]};
 assert.throws(()=>aggregateResults(nonzeroSuccess),/check_exit_code_mismatch/);
 const zeroFailure=allArms();
 zeroFailure[0]={...zeroFailure[0],checks:[{command:['node','--test'],ok:false,exitCode:0}]};
 assert.throws(()=>aggregateResults(zeroFailure),/check_exit_code_mismatch/);
 const emptyCommand=allArms();
 emptyCommand[0]={...emptyCommand[0],checks:[{command:[],ok:true,exitCode:0}]};
 assert.throws(()=>aggregateResults(emptyCommand),/check_invalid/);
 for(const exitCode of [null,undefined,-1,1.5,"1",NaN]){
  const malformed=allArms();
  malformed[0]={...malformed[0],checks:[{command:['node','--test'],ok:false,exitCode}]};
  assert.throws(()=>aggregateResults(malformed),/check_exit_code_mismatch/);
 }
 const validFailure=allArms();
 validFailure[0]={...validFailure[0],status:'FAIL',checks:[{command:['node','--test'],ok:false,exitCode:2}]};
 assert.equal(aggregateResults(validFailure).counts.FAIL,1);
});

test('aggregate rejects invalid status, missing evidence, and contradictory PASS',()=>{
 const rows=allArms();
 rows[0]={...rows[0],status:'MAYBE'};
 assert.throws(()=>aggregateResults(rows),/status_invalid/);
 const missing=allArms();missing[1]={...missing[1],checks:[]};
 assert.throws(()=>aggregateResults(missing),/checks_missing/);
 const contradiction=allArms();contradiction[2]={...contradiction[2],checks:[{command:['node','--test'],ok:false,exitCode:1}]};
 assert.throws(()=>aggregateResults(contradiction),/pass_contradicts_evidence/);
});
test('aggregate rejects inconsistent test counts and ABSTAIN without a reason',()=>{
 const counts=allArms();counts[0]={...counts[0],tests:{total:2,passed:1,failed:0}};
 assert.throws(()=>aggregateResults(counts),/test_counts_invalid/);
 const abstain=allArms({'quality-gate':'ABSTAIN'});abstain[3]={...abstain[3],detail:{}};
 assert.throws(()=>aggregateResults(abstain),/abstain_reason_missing/);
});

test('aggregate records all missing workers as ABSTAIN instead of inventing PASS',()=>{
 const report=aggregateResults([]);
 assert.equal(report.overall_status,'ABSTAIN');
 assert.equal(report.observed_arm_count,0);
 assert.equal(report.arm_count,6);
 assert.equal(report.missing_arms.length,6);
 assert.equal(report.counts.ABSTAIN,6);
 assert.equal(report.ledger_verified,true);
 assert.ok(report.arms.every(arm=>arm.missing&&arm.execution_mode==='not_executed'));
});

test('aggregate rejects inference counts or model claims that lack the arm contract',()=>{
 const missingCount=allArms();missingCount[0]={...missingCount[0],model_inference:true,model:'qwen2.5:0.5b'};
 assert.throws(()=>aggregateResults(missingCount),/inference_evidence_invalid/);
 const inflated=allArms();inflated[0]={...inflated[0],model_inference:false,real_inference_count:2,model:'qwen2.5:0.5b'};
 assert.throws(()=>aggregateResults(inflated),/inference_evidence_mismatch/);
 const wrongModel=allArms();wrongModel[0]={...wrongModel[0],model_inference:true,real_inference_count:2,model:'other-model'};
 assert.throws(()=>aggregateResults(wrongModel),/inference_evidence_mismatch/);
 const wrongCount=allArms();wrongCount[0]={...wrongCount[0],model_inference:true,real_inference_count:1,model:'qwen2.5:0.5b'};
 assert.throws(()=>aggregateResults(wrongCount),/inference_evidence_mismatch/);
});

test('aggregate measures more than four real inference calls across six arms',()=>{
 const rows=allArms();
 for(let index=0;index<rows.length;index+=1){
  rows[index].model_inference=true;
  rows[index].real_inference_count=2;
  rows[index].model='qwen2.5:0.5b';
 }
 const report=aggregateResults(rows);
 assert.equal(report.measured_real_inference_count,12);
 assert.equal(report.measured_real_inference_count>4,true);
});

test('workflow keeps brain summaries separate from service-arm results',()=>{
 assert.ok(workflow.includes('arm-${{ matrix.arm }}.json'));
 assert.ok(workflow.includes('arm-${{ matrix.arm }}-brain.json'));
 assert.ok(workflow.includes('path: arm-results'));
 assert.ok(workflow.includes('path: brain-results'));
 assert.ok(workflow.includes('--aggregate arm-results'));
 assert.equal(workflow.includes('arm-*.json'),false);
});
