'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const EDGE=(process.env.SWARM_EDGE_URL||'https://heavenzfire-mcp.hulszach51.workers.dev').replace(/\/$/,'');
const TOKEN=process.env.VORTEX_EDGE_TOKEN;
const DRY_RUN=process.env.SWARM_DRY_RUN==='1';
const WORKER_ID=(process.env.SWARM_WORKER_ID||('zdh-'+os.hostname().toLowerCase().replace(/[^a-z0-9-]/g,'-'))).slice(0,128);
const OUTBOX=path.resolve(process.env.VORTEX_OUTBOX_DIR||path.join(process.cwd(),'.vortex','receipts','outbox'));
const INTERVAL=Math.max(5000,Math.min(300000,Number(process.env.SWARM_HEARTBEAT_INTERVAL_MS||30000)));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function post(route,payload,headers={}){
 if(DRY_RUN)return {dry_run:true,route};
 const response=await fetch(EDGE+route,{method:'POST',headers:{authorization:'Bearer '+TOKEN,'content-type':'application/json',...headers},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw Object.assign(new Error('EDGE_HTTP_'+response.status),{status:response.status,body});
 return body;
}
async function register(){
 return post('/v1/swarm/workers/register',{worker_id:WORKER_ID,worker_kind:'service',role:'zdh-receipt-outbox',capabilities:['receipt.flush'],metadata:{host:os.hostname(),runtime:'node',inference:false}});
}
async function heartbeat(){
 return post('/v1/swarm/workers/heartbeat',{worker_id:WORKER_ID,observed_at:new Date().toISOString(),metadata:{outbox:true,inference:false}});
}
async function flushOutbox(){
 let names=[];try{names=(await fs.readdir(OUTBOX)).filter(n=>n.endsWith('.json')).sort();}catch(e){if(e.code==='ENOENT')return DRY_RUN?{dry_run:true,examined:0,eligible:0}:0;throw e;}
 if(DRY_RUN){let hashFieldValid=0;for(const name of names){const receipt=JSON.parse(await fs.readFile(path.join(OUTBOX,name),'utf8'));if(typeof receipt.receipt_hash==='string'&&/^[0-9a-f]{64}$/.test(receipt.receipt_hash))hashFieldValid++;}return {dry_run:true,examined:names.length,hash_field_valid:hashFieldValid};}
 const sentDir=path.join(path.dirname(OUTBOX),'sent');await fs.mkdir(sentDir,{recursive:true});
 let sent=0;
 for(const name of names){
  const file=path.join(OUTBOX,name);
  try{
   const receipt=JSON.parse(await fs.readFile(file,'utf8'));
   await post('/v1/receipts',receipt,{'Idempotency-Key':receipt.receipt_hash});
   await fs.rename(file,path.join(sentDir,name));sent++;
  }catch(e){if(e.status===409)continue;throw e;}
 }
 return sent;
}
async function main(){
 if(!DRY_RUN&&!TOKEN)throw new Error('VORTEX_EDGE_TOKEN_REQUIRED');
 await register();
 if(DRY_RUN&&process.argv.includes('--once')){
  await heartbeat();
  const outbox=await flushOutbox();
  process.stdout.write(JSON.stringify({mode:'dry-run',worker_id:WORKER_ID,heartbeat:'simulated',outbox})+'\n');
  return;
 }
 let stopped=false;const stop=()=>{stopped=true;};process.on('SIGINT',stop);process.on('SIGTERM',stop);
 while(!stopped){
  try{await heartbeat();const sent=await flushOutbox();if(sent)process.stdout.write('outbox_sent='+sent+'\n');}
  catch(e){process.stderr.write('swarm_daemon_cycle_blocked='+(e.status||e.message)+'\n');}
  await sleep(INTERVAL);
 }
}
if(require.main===module)main().catch(e=>{process.stderr.write('swarm_daemon_start_blocked='+e.message+'\n');process.exitCode=1;});
module.exports={register,heartbeat,flushOutbox,WORKER_ID,DRY_RUN};
