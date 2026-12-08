'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{performance}=require('node:perf_hooks');
const {scanRepository}=require('./scanner.cjs');
const {scanRepositoryParallel}=require('./incremental-scanner.cjs');
async function run(){
 const stages=[64,128,256,512,1024,2048,4096],rows=[];
 for(const count of stages){
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'hfdf-scale-')),repo=path.join(parent,'repo'),cache=path.join(parent,'cache','index.json');fs.mkdirSync(repo);
  try{
   const expected=Math.ceil(count/8),sink='inner'+'HTML';
   for(let i=0;i<count;i++){const source=i%8===0?'const el = {}; el.'+sink+' = "fixture";\n':'const value = '+i+';\n';fs.writeFileSync(path.join(repo,'fixture-'+String(i).padStart(5,'0')+'.js'),source);}
   let t=performance.now();const serial=scanRepository({root:repo,maxFileBytes:1024*1024,includeHidden:false});const serialMs=performance.now()-t;
   t=performance.now();const parallel=await scanRepositoryParallel({root:repo,cachePath:cache,workers:4,maxFileBytes:1024*1024});const parallelColdMs=performance.now()-t;
   t=performance.now();const warm=await scanRepositoryParallel({root:repo,cachePath:cache,workers:4,maxFileBytes:1024*1024});const parallelWarmMs=performance.now()-t;
   const pass=serial.summary.filesHashed===count&&parallel.summary.filesHashed===count&&serial.summary.findings===expected&&parallel.summary.findings===expected&&warm.summary.findings===expected&&warm.performance.cacheHits===count;
   rows.push({files:count,expectedFindings:expected,serialFindings:serial.summary.findings,parallelFindings:parallel.summary.findings,serialMs:Number(serialMs.toFixed(3)),parallelColdMs:Number(parallelColdMs.toFixed(3)),parallelWarmMs:Number(parallelWarmMs.toFixed(3)),coldSpeedup:Number((serialMs/parallelColdMs).toFixed(3)),warmSpeedup:Number((serialMs/parallelWarmMs).toFixed(3)),workers:parallel.scanner.workers,cacheHits:warm.performance.cacheHits,pass});
   if(!pass)throw Error('Parallel correctness assertion failed at '+count+' files');
  }finally{fs.rmSync(parent,{recursive:true,force:true});}
 }
 return{kind:'serial-vs-parallel-incremental-benchmark',generatedAt:new Date().toISOString(),stages:rows,allPass:rows.every(row=>row.pass),interpretation:'Speedup above 1.0 means faster than serial. Worker startup and filesystem I/O can make small scans slower. Cache avoids rule evaluation for unchanged content but still reads and hashes every file.'};
}
if(require.main===module){run().then(result=>{console.log(JSON.stringify(result,null,2));if(!result.allPass)process.exitCode=1;}).catch(error=>{console.error(error.stack||error);process.exitCode=1;});}
module.exports={run};
