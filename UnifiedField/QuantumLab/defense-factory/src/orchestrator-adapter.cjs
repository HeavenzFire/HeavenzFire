'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {runSixteenRoleField,callLocalModel}=require('../../sixteen-role-orchestrator.cjs');
function append(file,event){fs.mkdirSync(path.dirname(file),{recursive:true});fs.appendFileSync(file,JSON.stringify(event)+'\n',{encoding:'utf8'});}
async function runDefenseFactoryCouncil(options={}){
 const scan=options.scanReport;
 if(!scan||!scan.summary||!Array.isArray(scan.findings))throw new TypeError('scanReport with summary and findings is required');
 const outputDir=path.resolve(options.outputDir||path.join(__dirname,'..','reports','council'));
 fs.mkdirSync(outputDir,{recursive:true});
 const journal=path.join(outputDir,'events.jsonl');
 const goal=[
  'Perform an independent engineering review of the latest HeavenzFire Defense Factory scan. Do not execute code or modify files.',
  'Scan summary: '+JSON.stringify(scan.summary),
  'Scanner mode: '+String(scan.scanner&&scan.scanner.mode||'unknown'),
  'Findings sample: '+JSON.stringify(scan.findings.slice(0,12)),
  'Required deliverables: identify false-positive risks, propose scanner rule improvements, specify negative tests, assess worker/cache integrity, and define release gates.',
  'All runtime claims must be tied to supplied artifacts. Treat static findings as candidates, not confirmed vulnerabilities. Do not claim source edits or remediation.'
 ].join('\n');
 const result=await runSixteenRoleField({
  goal,endpoint:options.endpoint||process.env.HF_UNIFIED_FIELD_INFERENCE_URL||'http://127.0.0.1:11800',
  model:options.model||process.env.HF_UNIFIED_FIELD_MODEL||'heavenzfire-qwen-0.5b',
  roleModels:options.roleModels,maxParallel:options.maxParallel===undefined?1:options.maxParallel,
  maxTokens:options.maxTokens===undefined?384:options.maxTokens,
  timeoutMs:options.timeoutMs===undefined?0:options.timeoutMs,invoke:options.invoke||callLocalModel,
  onProgress:event=>append(journal,{kind:'orchestrator-progress',...event}),
  onRoleUpdate:record=>append(journal,{kind:'orchestrator-role-checkpoint',at:new Date().toISOString(),record})
 });
 const artifact={schemaVersion:'1.0.0',kind:'hfdf-sixteen-role-review',createdAt:new Date().toISOString(),scan:{generatedAt:scan.generatedAt,summary:scan.summary},orchestrator:{runId:result.runId,status:result.status,counts:result.counts,qualityGate:result.qualityGate,roleRecords:result.roleRecords},releaseDecision:'HOLD',releaseReason:'Model-generated review is not independent semantic verification; no source change or deployment is authorized by this adapter.',sourceDigest:crypto.createHash('sha256').update(JSON.stringify(scan.inventory||[])).digest('hex')};
 const file=path.join(outputDir,'review-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');
 fs.writeFileSync(file,JSON.stringify(artifact,null,2)+'\n',{flag:'wx'});
 append(journal,{kind:'orchestrator-review-finished',at:new Date().toISOString(),artifact:file,releaseDecision:'HOLD',qualityGate:result.qualityGate});
 return{artifactPath:file,journalPath:journal,releaseDecision:'HOLD',result};
}
module.exports={runDefenseFactoryCouncil};
