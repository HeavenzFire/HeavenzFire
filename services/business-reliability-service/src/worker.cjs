'use strict';
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { calculate } = require('./profitability');

const ROLES = Object.freeze([
  ['discovery','Discovery'], ['buyer-requirements','Buyer requirements'], ['public-page-inspection','Public-page inspection'],
  ['reliability-analysis','Reliability analysis'], ['security-evidence','Security evidence'], ['performance-review','Performance review'],
  ['customer-journey','Customer journey'], ['consented-lead-review','Consented lead-data review'], ['remediation-plan','Remediation planning'],
  ['report-generation','Report generation'], ['independent-qa','Independent QA'], ['documentation','Documentation'],
  ['cost-accounting','Cost accounting'], ['risk-policy','Risk and policy review'], ['revenue-verification','Revenue verification'], ['delivery-readiness','Delivery readiness']
]);
const STATES = Object.freeze(['QUEUED','RUNNING','SUCCEEDED','FAILED']);
function validateIntake(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('intake must be an object');
  const businessName = String(input.businessName || '').trim();
  const contact = String(input.contact || '').trim();
  const scope = String(input.scope || '').trim();
  let url;
  try { url = new URL(String(input.url || '')); } catch { throw new TypeError('url must be an absolute HTTP(S) URL'); }
  if (!businessName || businessName.length > 160) throw new TypeError('businessName is required (max 160 characters)');
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new TypeError('url must be credential-free HTTP(S) without a fragment');
  const host=url.hostname.toLowerCase();
  if (host==='localhost' || host.endsWith('.localhost') || host.endsWith('.local') || net.isIP(host)) throw new TypeError('url must identify a public DNS hostname; localhost and IP literals are blocked');
  if (input.onlinePublicCheckApproved === true && url.protocol !== 'https:') throw new TypeError('approved online public checks require HTTPS');
  if (!contact || contact.length > 240) throw new TypeError('contact is required (max 240 characters)');
  if (typeof input.authorization !== 'boolean') throw new TypeError('authorization must be an explicit boolean');
  const allowedScopes = ['public_page_review','authorized_active_test','consented_lead_data_review'];
  if (!allowedScopes.includes(scope)) throw new TypeError('scope must be one of: ' + allowedScopes.join(', '));
  if (!input.authorization && scope !== 'public_page_review') throw Object.assign(new Error('authorization_required_for_scope'), { code:'AUTHORIZATION_REQUIRED' });
  if (scope === 'consented_lead_data_review' && input.consentEvidence !== true) throw Object.assign(new Error('consent_evidence_required'), { code:'CONSENT_REQUIRED' });
  return Object.freeze({ businessName, url:url.toString(), contact, authorization:input.authorization, scope, consentEvidence:input.consentEvidence === true, onlinePublicCheckApproved:input.onlinePublicCheckApproved === true });
}
function finding(id,severity,title,evidence,fix) { const rationale=severity==='HIGH'?'Potentially blocks a key journey or creates a significant consent/control risk.':severity==='MEDIUM'?'May impair usability or reliability; verify scope and frequency.':'Lower-impact improvement; prioritize after blocking issues.'; return { id,severity,title,evidence,evidenceUrl:null,observedAt:new Date().toISOString(),severityRationale:rationale,reproducibleNextStep:fix,fix }; }
function buildStages(ctx) {
  const fixture = ctx.fixture || {};
  const findings = ctx.findings;
  return [
    async()=>({ role:'discovery', business:ctx.intake.businessName, scope:ctx.intake.scope, dataMode:ctx.dataMode }),
    async()=>({ role:'buyer-requirements', buyer:'small business operator', desiredOutcome:'reduce avoidable customer journey failures', acceptance:'reproducible evidence and prioritized fixes' }),
    async()=>{ const page=fixture.page||{}; let approvedPublicCheck=null; if(ctx.intake.onlinePublicCheckApproved){ if(ctx.intake.scope!=='public_page_review') throw Object.assign(new Error('online_check_scope_must_be_public_page_review'),{code:'SCOPE_DENIED'}); if(typeof ctx.publicPageCheck!=='function') throw Object.assign(new Error('approved_public_check_adapter_required'),{code:'PUBLIC_CHECK_ADAPTER_MISSING'}); approvedPublicCheck=await ctx.publicPageCheck(ctx.intake.url); } if(page.missingTitle) findings.push(finding('PAGE-001','MEDIUM','Page title is missing','Synthetic fixture: document title absent.','Add a concise, unique document title.')); return {role:'public-page-inspection',titlePresent:!page.missingTitle,linksChecked:fixture.links?.length||0,approvedOnlineCheck:approvedPublicCheck}; },
    async()=>{ const r=fixture.reliability||{}; if(r.brokenLinks>0) findings.push(finding('REL-001','HIGH','Broken customer-path links detected',`Synthetic fixture reports ${r.brokenLinks} broken internal links.`,`Repair or remove broken destinations; add a link check to release validation.`)); return {role:'reliability-analysis',brokenLinks:r.brokenLinks||0,availabilityEvidence:'synthetic fixture only'}; },
    async()=>{ const s=fixture.security||{}; if(s.missingSecurityHeaders) findings.push(finding('SEC-001','LOW','Security header review incomplete','Synthetic fixture marks baseline headers as absent.','Review HSTS, CSP, frame and content-type policy for the actual deployment; validate compatibility.')); return {role:'security-evidence',headersFlagged:!!s.missingSecurityHeaders,activeTestingPerformed:false}; },
    async()=>{ const p=fixture.performance||{}; if(p.estimatedLoadMs>2500) findings.push(finding('PERF-001','MEDIUM','Synthetic load-time indicator exceeds review threshold',`Fixture estimate: ${p.estimatedLoadMs} ms; this is not a field measurement.`,'Measure real-user performance with consented analytics or an authorized test; optimize largest contributors.')); return {role:'performance-review',fixtureLoadEstimateMs:p.estimatedLoadMs??null,measurement:'synthetic-not-live'}; },
    async()=>{ const j=fixture.journey||{}; if(j.checkoutSteps>4) findings.push(finding('JOURNEY-001','LOW','Customer journey may contain excess steps',`Synthetic fixture describes ${j.checkoutSteps} steps.`,'Review whether each step is necessary; preserve required disclosures and consent.')); return {role:'customer-journey',checkoutSteps:j.checkoutSteps??null}; },
    async()=>{ const lead=fixture.leadData||{}; if(ctx.intake.scope==='consented_lead_data_review' && lead.optOutMissing) findings.push(finding('CONSENT-001','HIGH','Opt-out handling evidence missing','Synthetic consent fixture indicates no recorded opt-out pathway.','Do not contact leads until consent, purpose, retention and opt-out controls are verified.')); return {role:'consented-lead-review',reviewed:ctx.intake.scope==='consented_lead_data_review',outboundMessagesSent:0,consentEvidence:ctx.intake.consentEvidence}; },
    async()=>({role:'remediation-plan',priorityOrder:findings.map(x=>x.id),fixCount:findings.length}),
    async()=>({role:'report-generation',format:'markdown',findingCount:findings.length}),
    async()=>{ const qa={passed:findings.every(x=>['HIGH','MEDIUM','LOW'].includes(x.severity)) && ctx.qaPass !== false, findingIds:findings.map(x=>x.id), checkedStages:ROLES.length }; if(!qa.passed) throw Object.assign(new Error('quality_gate_failed'),{code:'QA_FAILED'}); return {role:'independent-qa',...qa}; },
    async()=>({role:'documentation',limitations:['Synthetic fixture only; no real business was targeted.','No authenticated or active security testing was performed.','No live uptime, traffic, conversion or field-performance measurements.']}),
    async()=>{ const p=calculate(ctx.financialInputs||{}); return {role:'cost-accounting',pricePerJob:p.inputs.pricePerJob,laborCostPerJob:p.laborCostPerJob,computeApiCostPerJob:p.computeCostPerJob,projectedContributionPerJob:p.contributionPerJob}; },
    async()=>({role:'risk-policy',authorization:ctx.intake.authorization,scope:ctx.intake.scope,onlineCalls:0,customerDataExported:false}),
    async()=>({role:'revenue-verification',actualRevenue:0,currency:'USD',status:'NO_CUSTOMER_PAYMENT_EVIDENCE'}),
    async()=>({role:'delivery-readiness',deliverable:'customer-report.md',readyForHumanReview:true,publication:'NOT_AUTHORIZED'})
  ];
}
function md(value) { return String(value ?? '').replace(/[|]/g,'\\|').replace(/[\r\n]+/g,' '); }
function renderReport(job) {
  const rows=job.findings.map(f=>`| ${md(f.severity)} | ${md(f.id)} | ${md(f.title)} | ${md(f.evidence)} | ${md(job.intake.url)} (supplied; not fetched) | ${md(f.observedAt)} | ${md(f.severityRationale)} | ${md(f.reproducibleNextStep)} |`).join('\n');
  return `# Website Reliability & Customer-Journey Review\n\n**Status:** ${job.state==='FAILED'?'FAILED / DRAFT — NOT CUSTOMER-READY':'SYNTHETIC DEMONSTRATION — NOT A CUSTOMER ASSESSMENT'}  \n**Business:** ${md(job.intake.businessName)}  \n**URL supplied:** ${md(job.intake.url)}  \n**Scope:** ${md(job.intake.scope)}  \n**Job:** ${md(job.id)}\n\n## Findings\n\n| Severity | ID | Finding | Evidence | Source URL | Observed at | Severity rationale | Reproducible next step |\n|---|---|---|---|---|---|---|---|\n${rows || '| — | — | No fixture findings | No findings in this synthetic fixture | — | — | — | No action generated |'}\n\n## Evidence and reproducibility\n\nEach finding records the fixture observation, customer-supplied source URL (not fetched by this worker), report timestamp, severity rationale and a reproducible next step.\n\n## Prioritized remediation\n\n${job.findings.length ? job.findings.map((f,i)=>`${i+1}. **${f.severity} — ${f.title}:** ${f.fix}`).join('\n') : 'No fixes generated from the supplied fixture.'}\n\n## Limitations\n\n- Synthetic fixture data only; no real business was targeted.\n- No active testing, authenticated access, customer contact, lead messaging or data export.\n- Security observations are evidence prompts, not a certification or guarantee.\n- Performance values are fixture estimates, not field measurements.\n- No conversion, revenue or recovery outcome is promised.\n\n## Job accounting\n\n- Duration: ${job.durationMs} ms\n- Estimated compute/API cost: $${job.computeApiCostEstimate.toFixed(4)}\n- Draft service price: $${job.pricePerJob.toFixed(2)}\n- Actual revenue recorded: $${job.actualRevenue.toFixed(2)}\n`;
}
function createService(options={}) {
  const concurrency=options.concurrency??1;
  if(concurrency!==1) throw new RangeError('This initial service worker is intentionally fixed at concurrency 1');
  const reportDir=options.reportDir||path.join(__dirname,'..','reports');
  const queue=[]; let active=0;
  const now=options.now||(()=>Date.now());
  const jobs=new Map();
  const waiters=new Map();
  const storePath=options.storePath||null;
  function persistStore(){ if(!storePath)return; const records=[...jobs.values()].map(job=>({job:Object.fromEntries(Object.entries(job).filter(([k])=>k!=='__context')),ctx:job.__context||{intake:job.intake,fixture:{}}})); fsSync.mkdirSync(path.dirname(storePath),{recursive:true}); const tmp=storePath+'.tmp'; fsSync.writeFileSync(tmp,JSON.stringify({version:1,jobs:records},null,2)); fsSync.renameSync(tmp,storePath); }
  if(storePath&&fsSync.existsSync(storePath)){ try{ const saved=JSON.parse(fsSync.readFileSync(storePath,'utf8')); for(const rec of saved.jobs||[]){const job=rec.job;if(['QUEUED','RUNNING'].includes(job.state)){job.state='QUEUED';job.stageResults=[];job.stageTimings=[];job.startedAt=null;job.endedAt=null;const ctx={...(rec.ctx||{}),intake:job.intake,fixture:(rec.ctx||{}).fixture||{},findings:[]};job.__context=ctx;jobs.set(job.id,job);queue.push({job,ctx,resolveDone:()=>{}});}else jobs.set(job.id,job);} }catch(e){throw new Error('job store could not be loaded: '+e.message);} }
  async function persistReport(job) {
    await fs.mkdir(reportDir,{recursive:true});
    const file=path.join(reportDir,job.id+'.md');
    await fs.writeFile(file,renderReport(job),'utf8');
    job.reportPath=file;
  }
  async function execute(item) {
    const {job,ctx}=item;
    active++; job.state='RUNNING'; job.startedAt=new Date(now()).toISOString(); persistStore();
    const start=now();
    try {
      const stages=buildStages(ctx);
      for(let i=0;i<ROLES.length;i++) {
        const [roleId,roleName]=ROLES[i], t0=now();
        try {
          if(options.beforeStage) await options.beforeStage({job,roleId,index:i,attempt:job.retryCount});
          const output=await stages[i]();
          job.stageResults.push({role:roleId,name:roleName,output});
          job.stageTimings.push({role:roleId,durationMs:Math.max(0,now()-t0),state:'SUCCEEDED'});
        } catch(e) {
          job.stageTimings.push({role:roleId,durationMs:Math.max(0,now()-t0),state:'FAILED',error:e.code||e.message});
          if(e.retryable===true && job.retryCount < (options.maxRetries??1)) {
            job.retryCount++;
            job.stageResults=[]; job.stageTimings=[]; ctx.findings.length=0;
            i=-1;
            continue;
          }
          throw e;
        }
      }
      job.findings=ctx.findings.slice();
      job.durationMs=Math.max(0,now()-start); job.endedAt=new Date(now()).toISOString();
      const fin=calculate(ctx.financialInputs||{});
      job.computeApiCostEstimate=fin.computeCostPerJob;
      job.pricePerJob=fin.inputs.pricePerJob;
      job.grossRevenuePerJob=fin.grossRevenuePerJob;
      job.netRevenuePerJob=fin.netRevenuePerJob;
      job.laborCostPerJob=fin.laborCostPerJob;
      job.projectedContributionPerJob=fin.contributionPerJob;
      job.actualRevenue=0;
      await persistReport(job);
      job.state='SUCCEEDED';
      job.result={stageCount:job.stageResults.length,findingCount:job.findings.length,reportPath:job.reportPath};
    } catch(e) {
      job.findings=ctx.findings.slice();
      job.durationMs=Math.max(0,now()-start); job.endedAt=new Date(now()).toISOString();
      job.state='FAILED'; job.error={code:e.code||'JOB_FAILED',message:e.message};
      const fin=calculate(ctx.financialInputs||{});
      job.computeApiCostEstimate=fin.computeCostPerJob; job.pricePerJob=fin.inputs.pricePerJob; job.grossRevenuePerJob=fin.grossRevenuePerJob; job.netRevenuePerJob=fin.netRevenuePerJob; job.laborCostPerJob=fin.laborCostPerJob; job.projectedContributionPerJob=fin.contributionPerJob; job.actualRevenue=0;
      try { await persistReport(job); } catch(reportError) { job.reportError=reportError.message; }
    } finally {
      active--;
      persistStore(); item.resolveDone(job); const listeners=waiters.get(job.id)||[]; for(const resolve of listeners)resolve(job); waiters.delete(job.id);
      pump();
    }
  }
  function pump() {
    if(active>=concurrency || queue.length===0) return;
    const item=queue.shift();
    execute(item);
  }
  function enqueue(input, context={}) {
    const intake=validateIntake(input);
    const job={id:randomUUID(),state:'QUEUED',intake,createdAt:new Date(now()).toISOString(),startedAt:null,endedAt:null,durationMs:null,stageResults:[],stageTimings:[],findings:[],computeApiCostEstimate:0,pricePerJob:199,grossRevenuePerJob:199,netRevenuePerJob:199,laborCostPerJob:0,projectedContributionPerJob:0,actualRevenue:0,retryCount:0};
    const ctx={...context,intake,fixture:context.fixture||{},findings:[]};
    let resolveDone;
    const done=new Promise(resolve=>{resolveDone=resolve;});
    job.__context=ctx; jobs.set(job.id,job);
    queue.push({job,ctx,resolveDone}); persistStore();
    pump();
    return {job,done};
  }
  pump();
  return { enqueue, getJob:id=>jobs.get(id)||null, waitForJob:id=>{const job=jobs.get(id);if(!job)return Promise.reject(new Error('job not found'));if(['SUCCEEDED','FAILED'].includes(job.state))return Promise.resolve(job);return new Promise(resolve=>{const a=waiters.get(id)||[];a.push(resolve);waiters.set(id,a);});}, snapshot:()=>({concurrency,active,queued:queue.length,jobs:[...jobs.values()].map(j=>({...j,__context:undefined}))}) };
}
module.exports={ROLES,STATES,validateIntake,renderReport,createService};
