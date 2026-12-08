'use strict';
const path=require('node:path');
const {scanRepositoryParallel,writeReports}=require('./incremental-scanner.cjs');
async function main(){
 const args=process.argv.slice(2),root=args[0]?path.resolve(args[0]):path.resolve(__dirname,'..','..');
 const report=await scanRepositoryParallel({root,workers:4,maxFileBytes:2*1024*1024,includeHidden:false});
 const reports=writeReports(report,path.join(__dirname,'..','reports'));
 console.log(JSON.stringify({status:'completed',summary:report.summary,performance:report.performance,reports},null,2));
}
if(require.main===module)main().catch(error=>{console.error('[HFDF scan] '+String(error&&error.stack||error));process.exitCode=1;});
