import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
const worker = (await import('../src/index.ts')).default;
const TOKEN='local-test-token';
const env={SUPABASE_URL:'https://supabase.invalid',SUPABASE_SERVICE_ROLE_KEY:'local-service-role-placeholder',VORTEX_EDGE_TOKEN:TOKEN,SWARM_RATE_LIMIT_PER_MINUTE:'2'};
function req(path,{method='POST',body={},auth=true,ip='198.51.100.10',headers={}}={}){
 const h={'cf-connecting-ip':ip,...headers};
 if(auth)h.authorization='Bearer '+TOKEN;
 if(method!=='GET')h['content-type']='application/json';
 return new Request('https://worker.invalid'+path,{method,headers:h,body:method==='GET'?undefined:JSON.stringify(body)});
}
function json(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});}
test('health identity is preserved and remains public',async()=>{
 const r=await worker.fetch(req('/v1/health',{method:'GET'}),env);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,service:'heavenzfire-mcp',version:'v1'});
});
test('swarm routes reject missing bearer auth before ledger access',async()=>{
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;return json({});};
 try{const r=await worker.fetch(req('/v1/swarm/workers/register',{auth:false}),env);assert.equal(r.status,401);assert.equal(calls,0);}
 finally{globalThis.fetch=old;}
});
test('registration proxies the exact named RPC and payload',async()=>{
 const old=globalThis.fetch;let seen;
 globalThis.fetch=async(url,init)=>{seen={url:String(url),body:JSON.parse(init.body),method:init.method};return json({worker_id:'test-worker',status:'registered'});};
 try{const r=await worker.fetch(req('/v1/swarm/workers/register',{body:{worker_id:'test-worker',worker_kind:'service',role:'test'}}),env);
 assert.equal(r.status,200);assert.match(seen.url,/rpc\/register_swarm_worker$/);assert.deepEqual(seen.body,{p_worker:{worker_id:'test-worker',worker_kind:'service',role:'test'}});}
 finally{globalThis.fetch=old;}
});
test('claim reclaims expired work before issuing a claim RPC',async()=>{
 const old=globalThis.fetch;const calls=[];
 globalThis.fetch=async(url,init)=>{calls.push({url:String(url),body:JSON.parse(init.body)});return json(calls.length===1?{reclaimed_tasks:0}:{task_id:'t1',fencing_token:7});};
 try{const r=await worker.fetch(req('/v1/swarm/tasks/claim',{body:{worker_id:'worker-a',lease_ms:5000}}),env);
 assert.equal(r.status,200);assert.match(calls[0].url,/rpc\/reclaim_stale_swarm$/);assert.match(calls[1].url,/rpc\/claim_swarm_task$/);
 assert.equal(calls[1].body.p_worker_id,'worker-a');assert.equal(calls[1].body.p_lease_ms,5000);}
 finally{globalThis.fetch=old;}
});
test('existing receipt head route remains reachable on same worker',async()=>{
 const old=globalThis.fetch;let seen='';
 globalThis.fetch=async(url)=>{seen=String(url);return json([]);};
 try{const r=await worker.fetch(new Request('https://worker.invalid/v1/receipts/head?repo=HeavenzFire%2FHeavenzFire&branch=main',{headers:{authorization:'Bearer '+TOKEN}}),env);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{repo:'HeavenzFire/HeavenzFire',branch:'main',head_seq:0,head_hash:'GENESIS'});assert.match(seen,/receipt_chains/);}
 finally{globalThis.fetch=old;}
});
test('oversized swarm request is rejected before ledger access',async()=>{
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;return json({});};
 try{const r=await worker.fetch(req('/v1/swarm/workers/register',{ip:'198.51.100.88',headers:{'content-length':'262145'}}),env);assert.equal(r.status,413);assert.equal(calls,0);}
 finally{globalThis.fetch=old;}
});
test('per-isolate rate guard rejects requests beyond configured limit',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async()=>json({ok:true});
 try{
  for(let i=0;i<2;i++){const r=await worker.fetch(req('/v1/swarm/workers/register',{ip:'198.51.100.77'}),env);assert.equal(r.status,200);}
  const blocked=await worker.fetch(req('/v1/swarm/workers/register',{ip:'198.51.100.77'}),env);assert.equal(blocked.status,429);
 }finally{globalThis.fetch=old;}
});
test('ledger conflict is surfaced as HTTP 409 without exposing provider body',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async()=>new Response('TASK_FENCE_REJECTED internal details',{status:403});
 try{const r=await worker.fetch(req('/v1/swarm/tasks/complete',{ip:'198.51.100.99',body:{task_id:'t',worker_id:'w',fencing_token:1}}),env);
 assert.equal(r.status,409);assert.deepEqual(await r.json(),{error:'conflict'});}
 finally{globalThis.fetch=old;}
});

test('remaining swarm RPC routes preserve endpoint-to-RPC argument contracts',async()=>{
 const cases=[
  ['/v1/swarm/workers/heartbeat',{worker_id:'w1'},{name:'heartbeat_swarm_worker',key:'p_worker_id',value:'w1'},200],
  ['/v1/swarm/tasks',{idempotency_key:'k1'},{name:'create_swarm_task',key:'p_task',value:{idempotency_key:'k1'}},201],
  ['/v1/swarm/tasks/complete',{task_id:'t1',worker_id:'w1',fencing_token:2},{name:'complete_swarm_task',key:'p_task_id',value:'t1'},200],
  ['/v1/swarm/inference/begin',{worker_id:'w1',task_id:'t1',fencing_token:2},{name:'begin_swarm_inference',key:'p_worker_id',value:'w1'},200],
  ['/v1/swarm/inference/abort',{worker_id:'w1',task_id:'t1',fencing_token:2},{name:'abort_swarm_inference',key:'p_worker_id',value:'w1'},200],
  ['/v1/swarm/inference/record',{event_id:'e1',worker_id:'w1'},{name:'record_swarm_inference',key:'p_event',value:{event_id:'e1',worker_id:'w1'}},201],
  ['/v1/swarm/receipts/link',{receipt_hash:'a'.repeat(64)},{name:'link_swarm_receipt',key:'p_link',value:{receipt_hash:'a'.repeat(64)}},201],
  ['/v1/swarm/reclaim',{heartbeat_ttl_seconds:120},{name:'reclaim_stale_swarm',key:'p_heartbeat_ttl_seconds',value:120},200]
 ];
 const old=globalThis.fetch;
 try{
  for(let i=0;i<cases.length;i++){
   const [route,body,expected,status]=cases[i];let seen;
   globalThis.fetch=async(url,init)=>{seen={url:String(url),body:JSON.parse(init.body)};return json({ok:true});};
   const response=await worker.fetch(req(route,{body,ip:'203.0.113.'+(10+i)}),env);
   assert.equal(response.status,status,route);assert.match(seen.url,new RegExp('rpc/'+expected.name+'$'),route);
   assert.deepEqual(seen.body[expected.key],expected.value,route);
  }
 }finally{globalThis.fetch=old;}
});
