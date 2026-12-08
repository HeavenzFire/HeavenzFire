'use strict';
const fs=require('node:fs'),path=require('node:path');
const {runDefenseFactoryCouncil}=require('./orchestrator-adapter.cjs');
async function main(){
 const reports=path.join(__dirname,'..','reports');
 let reportPath=process.argv[2];
 if(!reportPath){
  const candidates=fs.readdirSync(reports).filter(name=>/^hfdf-.*\.json$/i.test(name)&&!/manifest/i.test(name)).sort();
  if(!candidates.length)throw Error('No HFDF scan reports found; pass an explicit report path.');
  reportPath=path.join(reports,candidates[candidates.length-1]);
 }
 if(!fs.existsSync(reportPath))throw Error('Scan report not found: '+reportPath);
 const scanReport=JSON.parse(fs.readFileSync(reportPath,'utf8').replace(/^\uFEFF/,''));
 const result=await runDefenseFactoryCouncil({scanReport});
 console.log(JSON.stringify({artifactPath:result.artifactPath,journalPath:result.journalPath,releaseDecision:result.releaseDecision,status:result.result.status,counts:result.result.counts,qualityGate:result.result.qualityGate},null,2));
}
if(require.main===module)main().catch(error=>{console.error('[HFDF council] '+String(error&&error.stack||error));process.exitCode=1;});
