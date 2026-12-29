interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  VORTEX_EDGE_TOKEN: string;
  SWARM_RATE_LIMIT_PER_MINUTE?: string;
}
const MAX = 262144;
const buckets = new Map<string,{window:number,count:number}>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
async function sha(s:string):Promise<string>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
function canon(v:any):string { if(Array.isArray(v)) return "["+v.map(canon).join(",")+"]"; if(v&&typeof v==="object") return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canon(v[k])).join(",")+"}"; return JSON.stringify(v); }
async function db(env:Env,path:string,init:RequestInit={}) {
  return fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/"+path,{...init,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"content-type":"application/json",prefer:"return=representation",...(init.headers||{})}});
}
async function authorized(req:Request,env:Env):Promise<boolean>{
  const header=req.headers.get("authorization")||"";
  const match=/^Bearer\s+(.+)$/i.exec(header);
  if(!match||!env.VORTEX_EDGE_TOKEN)return false;
  const a=await sha(match[1]),b=await sha(env.VORTEX_EDGE_TOKEN);
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function rateAllowed(req:Request,env:Env):boolean{
  const now=Date.now(),raw=Number(env.SWARM_RATE_LIMIT_PER_MINUTE||"60"),limit=Number.isFinite(raw)?Math.max(1,Math.min(600,Math.floor(raw))):60;
  const ip=req.headers.get("cf-connecting-ip")||"unknown";
  const old=buckets.get(ip);
  if(!old||now-old.window>=60000){buckets.set(ip,{window:now,count:1});}
  else if(old.count>=limit)return false;
  else old.count++;
  if(buckets.size>4096){for(const [k,v] of buckets)if(now-v.window>120000)buckets.delete(k);}
  return true;
}
async function body(req:Request):Promise<any>{
  const len=Number(req.headers.get("content-length")||0);if(len>MAX)throw new Error("BODY_TOO_LARGE");
  const raw=await req.text();if(new TextEncoder().encode(raw).length>MAX)throw new Error("BODY_TOO_LARGE");
  try{return JSON.parse(raw);}catch{throw new Error("INVALID_JSON");}
}
async function rpc(env:Env,name:string,args:Record<string,unknown>):Promise<any>{
  const res=await db(env,"rpc/"+name,{method:"POST",body:JSON.stringify(args)});
  const raw=await res.text();let value:any={};try{value=raw?JSON.parse(raw):{};}catch{}
  if(!res.ok){
    const conflict=/CONFLICT|FENCE|LEASE|ALREADY|IDENTITY/.test(raw);
    throw Object.assign(new Error(conflict?"CONTROL_CONFLICT":"LEDGER_UNAVAILABLE"),{status:conflict?409:503});
  }
  return value;
}
async function swarmRoute(req:Request,env:Env,u:URL):Promise<Response|null>{
  const path=u.pathname;
  if(!path.startsWith("/v1/swarm/"))return null;
  if(!["POST"].includes(req.method))return json({error:"method_not_allowed"},405);
  if(!await authorized(req,env))return json({error:"unauthorized"},401);
  if(!rateAllowed(req,env))return json({error:"rate_limited"},429);
  let data:any;try{data=await body(req);}catch(e){return json({error:(e as Error).message},(e as Error).message==="BODY_TOO_LARGE"?413:400);}
  try{
    if(path==="/v1/swarm/workers/register"){
      return json(await rpc(env,"register_swarm_worker",{p_worker:data}),200);
    }
    if(path==="/v1/swarm/workers/heartbeat"){
      if(typeof data.worker_id!=="string")return json({error:"invalid_worker_id"},400);
      return json(await rpc(env,"heartbeat_swarm_worker",{p_worker_id:data.worker_id,p_observed_at:data.observed_at||new Date().toISOString(),p_metadata:data.metadata||{}}),200);
    }
    if(path==="/v1/swarm/tasks"){
      return json(await rpc(env,"create_swarm_task",{p_task:data}),201);
    }
    if(path==="/v1/swarm/tasks/claim"){
      if(typeof data.worker_id!=="string")return json({error:"invalid_worker_id"},400);
      await rpc(env,"reclaim_stale_swarm",{p_heartbeat_ttl_seconds:90});\n      const lease=await rpc(env,"claim_swarm_task",{p_worker_id:data.worker_id,p_lease_ms:Number.isInteger(data.lease_ms)?data.lease_ms:90000});
      return json({lease},200);
    }
    if(path==="/v1/swarm/tasks/complete"){
      return json(await rpc(env,"complete_swarm_task",{p_task_id:data.task_id,p_worker_id:data.worker_id,p_fencing_token:data.fencing_token,p_receipt_hash:data.receipt_hash||null}),200);
    }
    if(path==="/v1/swarm/inference/begin")return json(await rpc(env,"begin_swarm_inference",{p_worker_id:data.worker_id,p_task_id:data.task_id,p_fencing_token:data.fencing_token}),200);\n    if(path==="/v1/swarm/inference/abort")return json(await rpc(env,"abort_swarm_inference",{p_worker_id:data.worker_id,p_task_id:data.task_id,p_fencing_token:data.fencing_token}),200);\n    if(path==="/v1/swarm/inference/record"){
      return json(await rpc(env,"record_swarm_inference",{p_event:data}),201);
    }
    if(path==="/v1/swarm/receipts/link"){
      return json(await rpc(env,"link_swarm_receipt",{p_link:data}),201);
    }
    if(path==="/v1/swarm/reclaim"){
      return json(await rpc(env,"reclaim_stale_swarm",{p_heartbeat_ttl_seconds:Number.isInteger(data.heartbeat_ttl_seconds)?data.heartbeat_ttl_seconds:90}),200);
    }
    return json({error:"not_found"},404);
  }catch(e){
    const err=e as Error&{status?:number};
    return json({error:err.message==="CONTROL_CONFLICT"?"conflict":"ledger_unavailable"},err.status||503);
  }
}
export default {
 async fetch(req:Request,env:Env):Promise<Response>{
  const u=new URL(req.url);
  if(req.method==="GET"&&u.pathname==="/v1/health")return json({ok:true,service:"heavenzfire-mcp",version:"v1"});
  const swarm=await swarmRoute(req,env,u);if(swarm)return swarm;
  // Existing VORTEX receipt routes remain on the same Worker and retain their contract.
  if(!["/v1/receipts","/v1/receipts/head"].includes(u.pathname))return json({error:"not_found"},404);
  if(!await authorized(req,env))return json({error:"unauthorized"},401);
  if(req.method==="GET"&&u.pathname==="/v1/receipts/head"){
   const repo=u.searchParams.get("repo"),branch=u.searchParams.get("branch");
   if(repo!=="HeavenzFire/HeavenzFire"||!branch)return json({error:"invalid_query"},400);
   const r=await db(env,"receipt_chains?select=repo,branch,head_seq,head_hash&repo=eq."+encodeURIComponent(repo)+"&branch=eq."+encodeURIComponent(branch));
   if(!r.ok)return json({error:"ledger_unavailable"},503);
   const a=await r.json() as any[];return json(a[0]||{repo,branch,head_seq:0,head_hash:"GENESIS"});
  }
  if(req.method!=="POST")return json({error:"method_not_allowed"},405);
  let r:any;try{r=await body(req);}catch(e){return json({error:(e as Error).message},(e as Error).message==="BODY_TOO_LARGE"?413:400);}
  if(!r||r.repo!=="HeavenzFire/HeavenzFire"||typeof r.branch!=="string"||!Number.isInteger(r.seq)||!r.receipt_hash||!r.timestamp_utc)return json({error:"invalid_receipt"},400);
  const ts=Date.parse(r.timestamp_utc);if(!Number.isFinite(ts))return json({error:"invalid_timestamp"},400);
  if(ts>Date.now()+300000)return json({error:"CLOCK_FUTURE"},400);
  const copy={...r};delete copy.receipt_hash;
  if(await sha(canon(copy))!==r.receipt_hash)return json({error:"hash_mismatch"},400);
  if(req.headers.get("Idempotency-Key")!==r.receipt_hash)return json({error:"idempotency_key_mismatch"},400);
  const resp=await db(env,"rpc/insert_receipt",{method:"POST",body:JSON.stringify({p_receipt:r})});
  if(resp.status===409||resp.status===400)return json({error:"chain_conflict"},409);
  if(!resp.ok)return json({error:"ledger_unavailable"},503);
  const result=await resp.json() as any;return json(result,result.status==="duplicate"?200:201);
 }
};
