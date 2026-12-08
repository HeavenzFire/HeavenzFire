'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Worker}=require('node:worker_threads');
const {walk,writeReports}=require('./scanner.cjs');
const CACHE_VERSION=1;
function loadCache(file){try{const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));return data.version===CACHE_VERSION&&data.entries&&typeof data.entries==='object'?data.entries:{};}catch(error){if(error.code==='ENOENT')return{};const quarantine=file+'.corrupt-'+Date.now();try{fs.renameSync(file,quarantine);}catch{}return{};}}
function saveCache(file,entries){fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.tmp-'+process.pid+'-'+Date.now();fs.writeFileSync(tmp,JSON.stringify({version:CACHE_VERSION,updatedAt:new Date().toISOString(),entries},null,2)+'\n',{flag:'wx'});try{fs.renameSync(tmp,file);}catch(error){try{fs.rmSync(tmp,{force:true});}catch{}throw error;}}
function runChunk(files,cache,maxFileBytes,extensions){return new Promise((resolve,reject)=>{const worker=new Worker(path.join(__dirname,'scan-worker.cjs'),{workerData:{files,cache,maxFileBytes,extensions}});let settled=false;worker.once('message',message=>{settled=true;worker.terminate().catch(()=>{});if(message&&message.ok)resolve(message.rows);else reject(new Error(message&&message.error||'scan worker failed'));});worker.once('error',error=>{if(!settled){settled=true;reject(error);}});worker.once('exit',code=>{if(!settled){settled=true;reject(new Error('scan worker exited before result, code='+code));}});});}
async function scanRepositoryParallel(options){
 const root=path.resolve(options.root),maxFileBytes=options.maxFileBytes||2*1024*1024;
 if(!fs.existsSync(root)||!fs.statSync(root).isDirectory())throw Error('Scan root must be an existing directory: '+root);
 const cachePath=path.resolve(options.cachePath||path.join(__dirname,'..','reports','cache','index.json')),lockPath=cachePath+'.lock';
 fs.mkdirSync(path.dirname(cachePath),{recursive:true});
 let lockFd;try{lockFd=fs.openSync(lockPath,'wx');fs.writeFileSync(lockFd,JSON.stringify({pid:process.pid,at:new Date().toISOString()}));}catch(error){if(error.code==='EEXIST')throw new Error('incremental cache is locked by another scan; refusing concurrent cache mutation');throw error;}
 try{
  const oldCache=loadCache(cachePath),walked=walk(root,{includeHidden:Boolean(options.includeHidden)}),files=walked.map(absolute=>({absolute,relative:path.relative(root,absolute).split(path.sep).join('/')}));
  const cpuCount=Math.max(1,os.cpus().length),workers=Math.max(1,Math.min(Number(options.workers)||Math.min(4,cpuCount),4,cpuCount,Math.max(1,files.length)));
  const chunks=Array.from({length:workers},()=>[]);files.forEach((file,index)=>chunks[index%workers].push(file));
  const extensions=require('./scanner.cjs').EXTENSIONS,batches=await Promise.all(chunks.map(chunk=>runChunk(chunk,oldCache,maxFileBytes,extensions)));
  const rows=batches.flat(),inventory=[],findings=[],skipped=[],nextCache=Object.create(null);let cacheHits=0,cacheMisses=0;
  for(const row of rows){if(row.inventory)inventory.push(row.inventory);if(row.skipped){skipped.push(row.skipped);continue;}findings.push(...row.findings);nextCache[row.file]=row.cacheRecord;if(row.cacheHit)cacheHits++;else cacheMisses++;}
  const live=new Set(files.map(file=>file.relative)),deleted=Object.keys(oldCache).filter(file=>!live.has(file)).length;
  const rank={critical:0,high:1,medium:2,low:3,info:4},severity={critical:0,high:0,medium:0,low:0,info:0};
  findings.sort((a,b)=>rank[a.severity]-rank[b.severity]||a.file.localeCompare(b.file)||a.line-b.line||a.ruleId.localeCompare(b.ruleId));for(const finding of findings)severity[finding.severity]++;
  saveCache(cachePath,nextCache);
  return{schemaVersion:'1.0.0',scanner:{name:'HeavenzFire Defense Factory',version:'0.3.0',mode:'read-only-static-incremental-parallel',workers},generatedAt:new Date().toISOString(),root,summary:{filesDiscovered:files.length,filesHashed:inventory.length,filesSkipped:skipped.length,findings:findings.length,severity},performance:{workers,cacheHits,cacheMisses,deletedFiles:deleted,cachePath},limitations:['Dependency manifests are inventoried but CVE status is not assessed.','No network access, runtime probing, exploit validation or automatic remediation.','Static matches require human review and may include false positives.','Incremental mode still reads and hashes files; it skips rule evaluation only when content hashes match.'],inventory,skipped,findings};
 }finally{try{fs.closeSync(lockFd);}catch{}try{fs.rmSync(lockPath,{force:true});}catch{}}
}
module.exports={scanRepositoryParallel,writeReports,loadCache,saveCache};
