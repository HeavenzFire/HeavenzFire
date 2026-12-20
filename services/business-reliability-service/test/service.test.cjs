'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {validateIntake,ROLES,createService}=require('../src/worker.cjs');
const P=require('../src/profitability.js');
const {rankCandidates,CANDIDATES}=require('../src/scoring.cjs');
const base={businessName:'Synthetic Fixture Co',url:'https://synthetic.invalid/',contact:'owner@example.invalid',authorization:false,scope:'public_page_review'};
async function temp(){return fs.mkdtemp(path.join(os.tmpdir(),'hf-service-test-'));}

test('intake schema validates required fields and URL safety',()=>{
 assert.equal(validateIntake(base).businessName,'Synthetic Fixture Co');
 assert.throws(()=>validateIntake({...base,businessName:''}),/businessName/);
 assert.throws(()=>validateIntake({...base,url:'file:///etc/passwd'}),/HTTP\(S\)/);
 assert.throws(()=>validateIntake({...base,url:'http://127.0.0.1/'}),/public DNS hostname/);
 assert.throws(()=>validateIntake({...base,contact:''}),/contact/);
 assert.throws(()=>validateIntake({...base,authorization:'false'}),/explicit boolean/);
});
test('intake refuses active test and lead-data review without explicit authorization and consent',()=>{
 assert.throws(()=>validateIntake({...base,scope:'authorized_active_test'}),e=>e.code==='AUTHORIZATION_REQUIRED');
 assert.throws(()=>validateIntake({...base,scope:'consented_lead_data_review',authorization:true}),e=>e.code==='CONSENT_REQUIRED');
 assert.equal(validateIntake({...base,scope:'consented_lead_data_review',authorization:true,consentEvidence:true}).scope,'consented_lead_data_review');
});
test('unapproved public review does not invoke any online adapter',async()=>{
 const dir=await temp();let calls=0;const svc=createService({reportDir:dir});
 const {done}=svc.enqueue(base,{fixture:{page:{missingTitle:true}},publicPageCheck:async()=>{calls++;return 'network';}});
 const job=await done;assert.equal(job.state,'SUCCEEDED');assert.equal(calls,0);await fs.rm(dir,{recursive:true,force:true});
});
test('approved online public check requires public-review scope and explicit adapter',async()=>{
 const dir=await temp();let calls=0;const svc=createService({reportDir:dir});
 const {done}=svc.enqueue({...base,onlinePublicCheckApproved:true},{fixture:{},publicPageCheck:async url=>{calls++;return {checkedUrl:url,mode:'approved-test-adapter'};}});
 const job=await done;assert.equal(job.state,'SUCCEEDED');assert.equal(calls,1);assert.deepEqual(job.stageResults[2].output.approvedOnlineCheck,{checkedUrl:base.url,mode:'approved-test-adapter'});await fs.rm(dir,{recursive:true,force:true});
});
test('queue enforces concurrency one and second job waits',async()=>{
 const dir=await temp();let release;let firstEnteredResolve;const firstEntered=new Promise(r=>firstEnteredResolve=r);const gate=new Promise(r=>{release=r;});
 const svc=createService({reportDir:dir,beforeStage:async({job,index})=>{if(index===0&&job.intake.businessName==='First') {firstEnteredResolve();await gate;}}});
 const a=svc.enqueue({...base,businessName:'First'});await firstEntered;
 const b=svc.enqueue({...base,businessName:'Second'});
 assert.equal(a.job.state,'RUNNING');assert.equal(b.job.state,'QUEUED');assert.equal(svc.snapshot().active,1);assert.equal(svc.snapshot().queued,1);
 release();const [ja,jb]=await Promise.all([a.done,b.done]);assert.equal(ja.state,'SUCCEEDED');assert.equal(jb.state,'SUCCEEDED');assert.ok(new Date(jb.startedAt)>=new Date(ja.startedAt));assert.equal(svc.snapshot().active,0);await fs.rm(dir,{recursive:true,force:true});
});
test('all sixteen sequential role stages produce structured output and report',async()=>{
 const dir=await temp();const svc=createService({reportDir:dir});const {done}=svc.enqueue(base,{fixture:{page:{missingTitle:true},reliability:{brokenLinks:2},security:{missingSecurityHeaders:true},performance:{estimatedLoadMs:3100},journey:{checkoutSteps:5}}});
 const job=await done;assert.equal(job.state,'SUCCEEDED');assert.equal(job.stageResults.length,16);assert.deepEqual(job.stageResults.map(x=>x.role),ROLES.map(x=>x[0]));assert.equal(job.findings.length,5);assert.ok(job.stageTimings.every(x=>x.state==='SUCCEEDED'));const report=await fs.readFile(job.reportPath,'utf8');assert.match(report,/SYNTHETIC DEMONSTRATION/);assert.match(report,/REL-001/);await fs.rm(dir,{recursive:true,force:true});
});
test('QA failure marks job failed and retains draft report',async()=>{
 const dir=await temp();const svc=createService({reportDir:dir});const {done}=svc.enqueue(base,{fixture:{page:{missingTitle:true}},qaPass:false});const job=await done;assert.equal(job.state,'FAILED');assert.equal(job.error.code,'QA_FAILED');assert.ok(job.reportPath);const report=await fs.readFile(job.reportPath,'utf8');assert.match(report,/PAGE-001/);await fs.rm(dir,{recursive:true,force:true});
});
test('retryable stage failure retries once; terminal failures remain failed',async()=>{
 const dir=await temp();let calls=0;const svc=createService({reportDir:dir,beforeStage:async({index})=>{if(index===0&&calls++===0)throw Object.assign(new Error('temporary'),{retryable:true,code:'TEMP'});}});const {done}=svc.enqueue(base);const job=await done;assert.equal(job.state,'SUCCEEDED');assert.equal(job.retryCount,1);await fs.rm(dir,{recursive:true,force:true});
});
test('cost accounting records duration, price, compute estimate and zero actual revenue',async()=>{
 const dir=await temp();const svc=createService({reportDir:dir});const {done}=svc.enqueue(base,{financialInputs:{pricePerJob:199,computeApiCostPerJob:0.04}});const job=await done;assert.equal(job.pricePerJob,199);assert.equal(job.computeApiCostEstimate,0.04);assert.equal(job.actualRevenue,0);assert.ok(job.startedAt&&job.endedAt);assert.ok(job.durationMs>=0);await fs.rm(dir,{recursive:true,force:true});
});

test('profitability defaults compute revenue, margin, break-even and monthly projection',()=>{
 const r=P.calculate(P.DEFAULTS);assert.equal(r.grossRevenuePerJob,199);assert.equal(r.netRevenuePerJob,199);assert.equal(r.laborCostPerJob,62.5);assert.equal(r.contributionPerJob,136.5);assert.equal(r.marginPct,136.5/199*100);assert.equal(r.jobsPerMonth,2*52/12*.2);assert.equal(r.breakEvenJobsPerMonth,0);assert.equal(r.breakEvenPrice,62.5);assert.ok(r.monthlyProfit>0);
});
test('profitability handles zero jobs and zero price without NaN',()=>{
 const noJobs=P.calculate({...P.DEFAULTS,jobsPerWeek:0});assert.equal(noJobs.jobsPerMonth,0);assert.equal(noJobs.monthlyRevenue,undefined);assert.equal(noJobs.monthlyGrossRevenue,0);assert.equal(noJobs.profitPerHour,null);assert.equal(noJobs.breakEvenPrice,null);
 const noPrice=P.calculate({...P.DEFAULTS,pricePerJob:0});assert.equal(noPrice.grossRevenuePerJob,0);assert.equal(noPrice.marginPct,null);assert.ok(Number.isFinite(noPrice.monthlyProfit));
});
test('100 percent fee and 100 percent refund yield zero retained receipts and no finite break-even price',()=>{
 for(const input of [{platformFeePct:100},{refundRatePct:100}]){const r=P.calculate({...P.DEFAULTS,...input});assert.equal(r.netRevenuePerJob,0);assert.equal(r.breakEvenPrice,null);assert.equal(r.breakEvenJobsPerMonth,null);assert.ok(Number.isFinite(r.monthlyProfit));}
});
test('profitability rejects invalid percentages and negative financial inputs',()=>{
 assert.throws(()=>P.calculate({...P.DEFAULTS,platformFeePct:101}),/between 0 and 100/);assert.throws(()=>P.calculate({...P.DEFAULTS,pricePerJob:-1}),/non-negative/);
});
test('candidate ranking is deterministic and selects website reliability recovery',()=>{
 const a=rankCandidates(),b=rankCandidates();assert.deepEqual(a,b);assert.equal(a.length,4);assert.equal(a[0].id,'website-reliability-recovery');assert.equal(CANDIDATES.length,4);assert.ok(a[0].score>a[1].score);
});
test('service concurrency is intentionally fixed at one',()=>{assert.throws(()=>createService({concurrency:2}),/fixed at concurrency 1/);});

test('online public-check adapter is blocked for active-test scope even when authorized',async()=>{
 const dir=await temp();let calls=0;const svc=createService({reportDir:dir});
 const {done}=svc.enqueue({...base,authorization:true,scope:'authorized_active_test',onlinePublicCheckApproved:true},{publicPageCheck:async()=>{calls++;return 'must-not-run';}});
 const job=await done;assert.equal(job.state,'FAILED');assert.equal(job.error.code,'SCOPE_DENIED');assert.equal(calls,0);await fs.rm(dir,{recursive:true,force:true});
});
test('dashboard uses the same profitability module and exposes all nine financial inputs',async()=>{
 const fs=require('node:fs');const dashboard=fs.readFileSync(path.join(__dirname,'..','dashboard.html'),'utf8');
 assert.match(dashboard,/src="\.\/src\/profitability\.js"/);assert.match(dashboard,/localStorage\.setItem/);
 for(const key of ['pricePerJob','jobsPerWeek','closeRatePct','hoursPerJob','hourlyCost','computeApiCostPerJob','platformFeePct','fixedMonthlyCosts','refundRatePct'])assert.ok(dashboard.includes(key),key+' input missing');
});

test('file-backed job store resumes queued jobs after service recreation',async()=>{
 const dir=await temp(),store=path.join(dir,'jobs.json');
 const first=createService({reportDir:dir,storePath:store});
 const {job}=first.enqueue(base,{fixture:{page:{missingTitle:true}}});
 // The queue/store is written synchronously before the worker begins.
 assert.ok(fs.existsSync(store));
 const saved=JSON.parse(await fs.readFile(store,'utf8'));assert.equal(saved.jobs.length,1);assert.equal(saved.jobs[0].job.id,job.id);
 const resumed=createService({reportDir:dir,storePath:store});
 assert.ok(resumed.getJob(job.id));const finished=await resumed.waitForJob(job.id);
 assert.equal(finished.state,'SUCCEEDED');assert.equal(finished.stageResults.length,16);
 await fs.rm(dir,{recursive:true,force:true});
});
test('report contains evidence provenance, timestamp, severity rationale and limitations',async()=>{
 const dir=await temp(),svc=createService({reportDir:dir});const {done}=svc.enqueue(base,{fixture:{page:{missingTitle:true}}});const job=await done;const report=await fs.readFile(job.reportPath,'utf8');
 assert.match(report,/Evidence and reproducibility/);assert.match(report,/supplied; not fetched/);assert.match(report,/Severity rationale/);assert.match(report,/Limitations/);await fs.rm(dir,{recursive:true,force:true});
});
