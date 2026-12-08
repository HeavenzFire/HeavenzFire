'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {scanRepositoryParallel,writeReports}=require('./src/incremental-scanner.cjs');
const {run:runBenchmark}=require('./src/benchmark-parallel.cjs');
const {appendEvent,recoverInterrupted,acquireLock,releaseLock}=require('./src/job-ledger.cjs');
const BASE=__dirname,ROOT=path.resolve(BASE,'..'),REPORTS=path.join(BASE,'reports'),STATE=path.join(REPORTS,'daily-autonomy.jsonl');
const INTERVAL_MS=60*60*1000,now=new Date(),stopAt=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime();
let cycle=0,stopping=false,running=false,timer=null;
fs.mkdirSync(REPORTS,{recursive:true});
const recovery=recoverInterrupted(STATE);cycle=recovery.latestCycle;
for(const item of recovery.interrupted)console.log('[HFDF daily] recovered interrupted cycle '+item.cycle+'; rerunning full cycle from hash cache');
const runnerLock=acquireLock(path.join(REPORTS,'daily-runner.lock'));
function append(event){appendEvent(STATE,event);}
async function executeCycle(){
 if(running){append({kind:'daily-cycle-skipped',at:new Date().toISOString(),reason:'previous_cycle_still_running'});return;}
 running=true;cycle++;const runId=require('node:crypto').randomUUID(),began=new Date().toISOString(),rssBefore=process.memoryUsage().rss;
 append({kind:'daily-cycle-started',runId,cycle,startedAt:began,root:ROOT,workerLimit:4});
 try{
  const tests=spawnSync(process.execPath,['--test'],{cwd:BASE,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  const testPassed=tests.status===0,benchmark=await runBenchmark();
  const report=await scanRepositoryParallel({root:ROOT,maxFileBytes:2*1024*1024,includeHidden:false,workers:4});
  const reportPaths=writeReports(report,REPORTS);
  const event={kind:'daily-autonomous-cycle',runId,cycle,startedAt:began,finishedAt:new Date().toISOString(),testPassed,testExitCode:tests.status,testOutput:(tests.stdout||'').slice(-10000),testError:(tests.stderr||'').slice(-5000),benchmark,repositoryScan:report.summary,performance:report.performance,reportPaths,rssBeforeBytes:rssBefore,rssAfterBytes:process.memoryUsage().rss,host:os.hostname(),status:testPassed&&benchmark.allPass?'completed':'quality-gate-failed'};
  append(event);append({kind:'daily-cycle-finished',runId,cycle,finishedAt:event.finishedAt,status:event.status});
  console.log(JSON.stringify({cycle,status:event.status,tests:testPassed,benchmark:benchmark.allPass,files:report.summary.filesHashed,findings:report.summary.findings,workers:report.performance.workers,cacheHits:report.performance.cacheHits,reportPaths}));
 }catch(error){
  const failedAt=new Date().toISOString();append({kind:'daily-autonomous-cycle',runId,cycle,startedAt:began,finishedAt:failedAt,status:'error',error:String(error&&error.stack||error)});append({kind:'daily-cycle-failed',runId,cycle,finishedAt:failedAt,error:String(error&&error.message||error)});console.error('[HFDF daily] cycle '+cycle+' error: '+String(error&&error.message||error));
 }finally{running=false;}
}
function stop(){if(stopping)return;stopping=true;if(timer)clearInterval(timer);append({kind:'daily-autonomy-stopped',at:new Date().toISOString(),cycles:cycle,reason:'local-day-boundary'});console.log('[HFDF daily] stopped at local day boundary; cycles='+cycle);releaseLock(runnerLock);}
console.log('[HFDF daily] v0.3 started; interval=60m; stopAt='+new Date(stopAt).toISOString()+'; bounded worker pool=4; source modifications disabled');
executeCycle();
timer=setInterval(()=>{if(Date.now()>=stopAt){stop();return;}executeCycle();},INTERVAL_MS);
setTimeout(stop,Math.max(1,stopAt-Date.now()));
process.on('SIGINT',stop);process.on('SIGTERM',stop);process.on('exit',()=>releaseLock(runnerLock));
