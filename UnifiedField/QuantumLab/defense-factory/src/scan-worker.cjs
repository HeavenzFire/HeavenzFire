'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path');
const {scanText,sha256}=require('./scanner.cjs');
try{
 const rows=[];
 for(const full of workerData.files){
  const file=full.relative,st=fs.statSync(full.absolute);
  if(st.size>workerData.maxFileBytes){rows.push({file,skipped:{file,reason:'over_max_file_bytes',size:st.size}});continue;}
  const buf=fs.readFileSync(full.absolute),hash=sha256(buf),prior=workerData.cache[file],inventory={file,size:st.size,sha256:hash};
  if(buf.includes(0)){rows.push({file,inventory,skipped:{file,reason:'binary_content'}});continue;}
  if(prior&&prior.sha256===hash){rows.push({file,inventory,findings:prior.findings||[],cacheHit:true,cacheRecord:prior});continue;}
  const findings=workerData.extensions.has(path.extname(full.absolute).toLowerCase())||path.basename(full.absolute).toLowerCase()==='dockerfile'?scanText(file,buf.toString('utf8')):[];
  rows.push({file,inventory,findings,cacheHit:false,cacheRecord:{sha256:hash,size:st.size,findings}});
 }
 parentPort.postMessage({ok:true,rows});
}catch(error){parentPort.postMessage({ok:false,error:String(error&&error.stack||error)});}
