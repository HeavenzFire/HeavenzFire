'use strict';
const fs=require('node:fs'),path=require('node:path');
const {OnlineSwarm}=require('./online-swarm.cjs');
const {createGeminiAdapter,acquireQuotaLease}=require('./gemini-adapter.cjs');
function integer(name){const n=Number(process.env[name]);return Number.isSafeInteger(n)&&n>=0?n:0;}
async function main(){
 const taskFile=process.env.HF_SWARM_TASK_FILE;
 if(!taskFile)throw Error('HF_SWARM_TASK_FILE_required');
 const tasks=JSON.parse(fs.readFileSync(path.resolve(taskFile),'utf8').replace(/^\uFEFF/,''));
 if(!Array.isArray(tasks))throw Error('task_file_must_contain_json_array');
 const quotaVerified=process.env.HF_GEMINI_QUOTA_VERIFIED==='true';
 const freeOnly=process.env.HF_GEMINI_FREE_TIER_ONLY==='true';
 const paidFallback=process.env.HF_GEMINI_PAID_FALLBACK==='true';
 const quota=quotaVerified?{
  rpm:integer('HF_GEMINI_RPM'),tpm:integer('HF_GEMINI_TPM'),rpd:integer('HF_GEMINI_RPD'),
  requestsTodayUsed:process.env.HF_GEMINI_REQUESTS_TODAY_USED===undefined?NaN:integer('HF_GEMINI_REQUESTS_TODAY_USED'),
  maxConcurrency:integer('HF_GEMINI_MAX_CONCURRENCY'),
  freeTierOnly:freeOnly,paidFallback,budgetUsd:0
 }:null;
 const onlineConcurrency=integer('HF_GEMINI_MAX_CONCURRENCY')||32;
 const adapter=createGeminiAdapter();
 const runner=new OnlineSwarm({
  stateDir:process.env.HF_SWARM_STATE_DIR||path.join(process.cwd(),'swarm-state',String(process.env.GITHUB_RUN_ID||'local')),
  modelId:process.env.HF_GEMINI_MODEL||'gemini-3.5-flash-lite',
  batchSize:integer('HF_SWARM_BATCH_SIZE')||20,timeoutMs:integer('HF_SWARM_TIMEOUT_MS')||9000,
  concurrency:1,onlineConcurrency,quota,
  verifyModel:adapter.verifyModel,infer:adapter.infer,
  acquireQuotaLease:async input=>acquireQuotaLease({request:{
   modelId:input.modelId,taskCount:input.tasks.length,estimatedTokens:input.estimatedTokens,
   maxConcurrency:onlineConcurrency,runId:process.env.GITHUB_RUN_ID||'local',
   shardIndex:integer('HF_SWARM_SHARD_INDEX'),shardCount:integer('HF_SWARM_SHARD_COUNT')||1
  }})
 });
 const result=await runner.run(tasks,{
  runId:process.env.GITHUB_RUN_ID||'local',
  shardIndex:integer('HF_SWARM_SHARD_INDEX'),
  shardCount:integer('HF_SWARM_SHARD_COUNT')||1
 });
 process.stdout.write(JSON.stringify(result)+'\n');
 if(result.status!=='complete')process.exitCode=2;
}
main().catch(error=>{process.stderr.write('online_swarm_failed_closed:'+String(error&&error.message||'unknown')+'\n');process.exitCode=2;});
