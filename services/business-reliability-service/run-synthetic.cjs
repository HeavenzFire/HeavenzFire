'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createService}=require('./src/worker.cjs');
const {rankCandidates}=require('./src/scoring.cjs');
const P=require('./src/profitability.js');
(async()=>{
 const reportDir=path.join(__dirname,'reports');
 const svc=createService({concurrency:1,reportDir});
 const started=process.hrtime.bigint();
 const {done}=svc.enqueue({businessName:'SYNTHETIC DEMO — Fixture Business',url:'https://synthetic.invalid/',contact:'fixture-owner@example.invalid',authorization:false,scope:'public_page_review',onlinePublicCheckApproved:false},{
  fixture:{page:{missingTitle:true},reliability:{brokenLinks:2},security:{missingSecurityHeaders:true},performance:{estimatedLoadMs:3100},journey:{checkoutSteps:5},leadData:{optOutMissing:true}},
  financialInputs:{...P.DEFAULTS,computeApiCostPerJob:0}
 });
 const job=await done;
 const runtimeMs=Number(process.hrtime.bigint()-started)/1e6;
 const summary={
  label:'SYNTHETIC_ONLY_NO_REAL_BUSINESS_TARGETED',jobId:job.id,state:job.state,
  createdAt:job.createdAt,startedAt:job.startedAt,endedAt:job.endedAt,
  stagesCompleted:job.stageResults.length,stageTimings:job.stageTimings,
  findings:job.findings.length,findingsBySeverity:job.findings.reduce((a,f)=>(a[f.severity]=(a[f.severity]||0)+1,a),{}),
  runtimeMs:Number(runtimeMs.toFixed(3)),workerDurationMs:job.durationMs,
  computeApiCostEstimate:job.computeApiCostEstimate,priceHypothesis:job.pricePerJob,
  grossRevenuePerJob:job.grossRevenuePerJob,netRevenuePerJob:job.netRevenuePerJob,
  laborCostPerJob:job.laborCostPerJob,projectedContributionPerJob:job.projectedContributionPerJob,
  actualRevenue:job.actualRevenue,retryCount:job.retryCount,onlineCalls:0,
  reportPath:'reports/synthetic-demo-report.md',
  stageNames:job.stageResults.map(x=>x.role),
  ranking:rankCandidates().map(x=>({id:x.id,score:x.score}))
 };
 if(job.state!=='SUCCEEDED') throw new Error('Synthetic run failed: '+JSON.stringify(job.error));
 const report=await fs.readFile(job.reportPath,'utf8');
 await fs.writeFile(path.join(reportDir,'synthetic-demo-report.md'),report,'utf8');
 await fs.writeFile(path.join(reportDir,'synthetic-demo-result.json'),JSON.stringify(summary,null,2)+'\n','utf8');
 process.stdout.write(JSON.stringify(summary,null,2)+'\n');
})().catch(e=>{console.error(e);process.exitCode=1;});
