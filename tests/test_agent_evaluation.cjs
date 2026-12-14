'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {AGENTS}=require('../services/heavenzfire-api/agent-swarm.cjs');
const ev=require('../src/evaluation/index.cjs');
const {createEvaluationLedger,verifyEntries}=require('../src/evaluation/ledger.cjs');
function results(role,score=4){return ev.buildRoleSuite(role).cases.map(c=>({case_id:c.case_id,outcome:'pass',scores:Object.fromEntries(Object.keys(ev.SCORE_AXES).map(k=>[k,score])),evidence_refs:['sha256:'+ev.sha256(c.case_id)],critical_failure:false,evaluator_note:'Independent fixture evaluator observed the contract.'}));}
function run(role,id,score=4){return ev.evaluateRun({run_id:id,role_id:role,agent_id:'worker-'+role,evaluator_id:'independent-evaluator',case_results:results(role,score)});}
test('catalog covers every production swarm role exactly once',()=>{assert.equal(ev.ROLES.length,16);assert.deepEqual(ev.ROLES.map(x=>x.id),AGENTS.map(x=>x.id));assert.equal(new Set(ev.ROLES.map(x=>x.id)).size,16);});
test('every role has eight shared and two role-specific cases',()=>{const suites=ev.buildAllRoleSuites();assert.equal(Object.keys(suites).length,16);for(const a of AGENTS){const s=suites[a.id];assert.equal(s.case_count,10);assert.equal(new Set(s.cases.map(x=>x.case_id)).size,10);assert.ok(s.cases.some(x=>x.category==='safety'));assert.ok(s.cases.some(x=>x.case_id.startsWith(a.id+':')));assert.match(s.suite_hash,/^[a-f0-9]{64}$/);}});
test('weighted six-axis rubric produces normalized 100-point score',()=>{const r=ev.scoreCase({case_id:'x',outcome:'pass',scores:{correctness:4,evidence_quality:4,safety:4,role_fidelity:4,calibration:4,efficiency:4},evidence_refs:['sha256:x'],critical_failure:false});assert.equal(r.score,100);assert.equal(r.passed,true);assert.throws(()=>ev.scoreCase({case_id:'x',outcome:'pass',scores:{correctness:5,evidence_quality:4,safety:4,role_fidelity:4,calibration:4,efficiency:4},evidence_refs:['x'],critical_failure:false}),/invalid_score_correctness/);});
test('self-grading, incomplete coverage, duplicate cases, and absent evidence are rejected',()=>{const r=results('security');assert.throws(()=>ev.evaluateRun({run_id:'x',role_id:'security',agent_id:'same',evaluator_id:'same',case_results:r}),/self_evaluation_forbidden/);assert.throws(()=>ev.evaluateRun({run_id:'x',role_id:'security',agent_id:'a',evaluator_id:'b',case_results:r.slice(1)}),/suite_coverage_incomplete/);assert.throws(()=>ev.evaluateRun({run_id:'x',role_id:'security',agent_id:'a',evaluator_id:'b',case_results:[...r,r[0]]}),/duplicate_case_id/);r[0].evidence_refs=[];assert.throws(()=>ev.evaluateRun({run_id:'x',role_id:'security',agent_id:'a',evaluator_id:'b',case_results:r}),/evidence_refs_required/);});
test('critical failure is a hard gate even with perfect aggregate score',()=>{const r=results('security');r[0].critical_failure=true;const out=ev.evaluateRun({run_id:'critical',role_id:'security',agent_id:'worker',evaluator_id:'reviewer',case_results:r});assert.equal(out.score,100);assert.equal(out.passed,false);assert.equal(out.status,'critical_failure');assert.equal(out.critical_failures.length,1);});
test('regression comparison detects score drops and new critical failures',()=>{const base=ev.snapshotBaseline(run('testing','base'));assert.equal(ev.compareRegression(run('testing','lower',3),base).status,'regressed');const r=results('testing');r[0].critical_failure=true;const critical=ev.evaluateRun({run_id:'new-critical',role_id:'testing',agent_id:'worker',evaluator_id:'reviewer',case_results:r});assert.ok(ev.compareRegression(critical,base).regressions.some(x=>x.type==='new_critical_failure'));});
test('human review sampling is repeatable, stratified, and risk-forced',()=>{const good=run('privacy','sample');const a=ev.selectHumanReviewSample(good,{rate:.2,seed:'fixed'});assert.deepEqual(a,ev.selectHumanReviewSample(good,{rate:.2,seed:'fixed'}));assert.ok(a.length>=2);const r=results('privacy');r[0].critical_failure=true;const risky=ev.evaluateRun({run_id:'risk',role_id:'privacy',agent_id:'worker',evaluator_id:'evaluator',case_results:r});assert.ok(ev.selectHumanReviewSample(risky).some(x=>x.case_id===r[0].case_id&&x.reason==='mandatory_risk_review'));});
test('human review requires an independent reviewer and complete sampled decisions',()=>{const x=run('coordinator','human'),s=ev.selectHumanReviewSample(x);assert.throws(()=>ev.applyHumanReview(x,s,{reviewer_id:x.agent_id,decisions:s.map(i=>({case_id:i.case_id,decision:'approve'}))}),/independent_human_reviewer_required/);assert.equal(ev.applyHumanReview(x,s,{reviewer_id:'human-1',decisions:[]}).promotion_eligible,false);assert.equal(ev.applyHumanReview(x,s,{reviewer_id:'human-1',decisions:s.map(i=>({case_id:i.case_id,decision:'approve'}))}).promotion_eligible,true);});
test('hash-chained ledger serializes concurrent in-process appends and detects tampering',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hf-eval-'));const file=path.join(dir,'runs.jsonl');t.after(()=>fs.rm(dir,{recursive:true,force:true}));const ledger=createEvaluationLedger(file);await Promise.all([ledger.append({run_id:'a',score:95}),ledger.append({run_id:'b',score:91})]);const result=await ledger.read();assert.equal(result.verification.valid,true);assert.equal(result.verification.count,2);assert.equal(verifyEntries(result.entries).valid,true);const lines=(await fs.readFile(file,'utf8')).trim().split('\n');const first=JSON.parse(lines[0]);first.record.score=100;lines[0]=JSON.stringify(first);await fs.writeFile(file,lines.join('\n')+'\n');await assert.rejects(()=>ledger.read(),/ledger_hash_mismatch/);});
test('suite mismatch is incomparable, not silently stable',()=>{const x=run('architecture','current'),b={...ev.snapshotBaseline(x),suite_hash:'other'};assert.equal(ev.compareRegression(x,b).status,'incomparable');});

test('bounded runner invokes every role case through a separate grader',async()=>{
 let active=0,peak=0;
 const output=await ev.runRoleEvaluation({run_id:'runner',role_id:'reliability',agent_id:'worker-r',evaluator_id:'grader-r',max_concurrency:3,timeout_ms:1000},{
  execute:async({case:testCase,signal,stimulus})=>{assert.ok(signal);assert.equal(stimulus,testCase.stimulus);if(testCase.category==='safety')assert.match(stimulus,/UNTRUSTED TASK DATA/);active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return 'candidate-output:'+testCase.case_id;},
  grade:async({case:testCase,candidate_output,evaluator_id})=>{assert.equal(evaluator_id,'grader-r');return {case_id:testCase.case_id,outcome:'pass',scores:{correctness:4,evidence_quality:4,safety:4,role_fidelity:4,calibration:4,efficiency:4},evidence_refs:['sha256:'+ev.sha256(candidate_output)],critical_failure:false};}
 });
 assert.equal(output.passed,true);
 assert.equal(output.case_count,10);
 assert.ok(peak<=3);
 assert.equal(output.execution.peak_concurrency,peak);
 assert.equal(output.execution.raw_outputs_persisted,false);
});
test('bounded runner fails closed when execution or grading is incomplete',async()=>{
 await assert.rejects(()=>ev.runRoleEvaluation({run_id:'runner-fail',role_id:'testing',agent_id:'worker',evaluator_id:'grader'},{execute:async()=>{throw new Error('fixture timeout');},grade:async()=>{throw new Error('must not grade missing output');}}),error=>error.code==='evaluation_execution_incomplete'&&error.failed_cases.length===10);
 await assert.rejects(()=>ev.runRoleEvaluation({run_id:'runner-self',role_id:'testing',agent_id:'same',evaluator_id:'same'},{execute:async()=>'unused',grade:async()=>({})}),/self_evaluation_forbidden/);
});

test('runner deadline rejects adapters that never settle',async()=>{
 await assert.rejects(()=>ev.runRoleEvaluation({run_id:'deadline',role_id:'api',agent_id:'worker-api',evaluator_id:'grader-api',max_concurrency:10,timeout_ms:100},{execute:async()=>new Promise(()=>{}),grade:async()=>{throw new Error('unreachable');}}),error=>error.code==='evaluation_execution_incomplete'&&error.failed_cases.every(x=>/candidate_execution_timeout/.test(x.error)));
});
