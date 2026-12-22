'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {ROLES,ROLE_RULES,createConfiguredDispatcher,createSwarmOrchestrator}=require('../swarm16-runtime.cjs');

test('canonical roster is exactly 16 and starts honestly labeled local',()=>{
 assert.equal(ROLES.length,16);assert.equal(new Set(ROLES.map(r=>r.id)).size,16);
 assert.ok(ROLES.every(r=>r.configuredKind==='local_deterministic'&&r.liveProvider===null&&r.liveModel===null));
 assert.equal(Object.keys(ROLE_RULES).length,16);assert.ok(Object.values(ROLE_RULES).every(r=>r.length>=5));
});
test('offline executes 16 local tasks and makes no provider request',async()=>{
 let calls=0;const swarm=createSwarmOrchestrator({mode:'offline',fetchImpl:async()=>{calls++;throw Error('unexpected network');}});
 const report=await swarm.run({mission:'offline fixture'});
 assert.equal(report.counts.total,16);assert.equal(report.counts.completed,16);assert.equal(report.counts.liveLlm,0);assert.equal(report.counts.localDeterministic,16);assert.equal(calls,0);
 assert.ok(report.results.every(r=>r.output.includes('LOCAL DETERMINISTIC WORKER')&&r.output.includes('EVIDENCE_NEEDED')));
});
test('online mode fails closed without configured provider credentials',()=>{
 assert.throws(()=>createSwarmOrchestrator({mode:'online',env:{}}),{code:'provider_not_configured'});
 assert.throws(()=>createSwarmOrchestrator({mode:'online',provider:'openai',model:'m',env:{}}),{code:'provider_not_configured'});
});
test('online labels provider and model only after provider calls return output',async()=>{
 let calls=0;const fetchImpl=async(url,opts)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(opts.headers.authorization,'Bearer test-key');return{ok:true,json:async()=>({output_text:'live answer'})};};
 const swarm=createSwarmOrchestrator({mode:'online',provider:'openai',model:'test-model',apiKey:'test-key',maxConcurrency:4,fetchImpl});
 const report=await swarm.run({mission:'live fixture'});
 assert.equal(calls,16);assert.equal(report.counts.liveLlm,16);assert.equal(report.counts.localDeterministic,0);
 assert.ok(report.results.every(r=>r.executionKind==='live_llm'&&r.provider==='openai'&&r.model==='test-model'));
});
test('unidentified injected worker output is not mislabeled as a live LLM',async()=>{
 const swarm=createSwarmOrchestrator({mode:'online',liveDispatch:async()=>({text:'stub output'}),maxAttempts:1});
 const report=await swarm.run({mission:'identity fixture'});
 assert.equal(report.counts.liveLlm,0);assert.equal(report.counts.failed,16);
 assert.ok(report.results.every(r=>r.executionKind==='not_completed'&&r.errorCode==='live_identity_missing'));
});
test('hybrid retries failed live dispatch and records deterministic fallback',async()=>{
 let calls=0;const swarm=createSwarmOrchestrator({mode:'hybrid',liveDispatch:async()=>{calls++;throw Object.assign(Error('unavailable'),{code:'provider_error'});},maxAttempts:2,maxConcurrency:16});
 const report=await swarm.run({mission:'hybrid fixture'});
 assert.equal(calls,32);assert.equal(report.mode,'hybrid');assert.equal(report.counts.completed,16);assert.equal(report.counts.liveLlm,0);assert.equal(report.counts.localDeterministic,16);
 assert.ok(report.results.every(r=>r.fallback===true&&r.fallbackReason==='provider_error'));
});
test('hybrid falls back when provider configuration is incomplete',async()=>{
 const swarm=createSwarmOrchestrator({mode:'hybrid',provider:'openai',model:'configured-model',env:{}});
 const report=await swarm.run({mission:'missing credentials'});
 assert.equal(report.counts.localDeterministic,16);
 assert.ok(report.results.every(r=>r.fallback===true&&r.fallbackReason==='provider_not_configured'));
});
test('global concurrency, queue accounting, and health are bounded',async()=>{
 let active=0,peak=0;const swarm=createSwarmOrchestrator({mode:'online',liveDispatch:async()=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,4));active--;return{text:'ok',provider:'fixture',model:'m'};},maxConcurrency:3});
 const report=await swarm.run({mission:'concurrency fixture'});
 assert.ok(peak<=3);assert.equal(report.peakConcurrency,3);assert.equal(swarm.health().rosterSize,16);assert.equal(swarm.health().active,0);assert.equal(swarm.health().queued,0);
});
test('concurrency limit is shared across simultaneous runs on one runtime',async()=>{
 let active=0,peak=0;const swarm=createSwarmOrchestrator({mode:'online',maxConcurrency:2,liveDispatch:async()=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;return{text:'ok',provider:'fixture',model:'m'};}});
 const reports=await Promise.all([swarm.run({mission:'run one'}),swarm.run({mission:'run two'})]);
 assert.ok(reports.every(r=>r.counts.completed===16));assert.ok(peak<=2);assert.equal(swarm.health().queued,0);assert.equal(swarm.health().completedRuns,2);
});
test('live retries, timeouts, and local retries are bounded',async()=>{
 const attempts=new Map();const retry=createSwarmOrchestrator({mode:'online',liveDispatch:async({agent})=>{const n=(attempts.get(agent.id)||0)+1;attempts.set(agent.id,n);if(n===1)throw Error('transient');return{text:'recovered',provider:'fixture',model:'m'};},maxAttempts:2});
 const recovered=await retry.run({mission:'retry fixture'});assert.ok(recovered.results.every(r=>r.attempts===2));
 const timeout=createSwarmOrchestrator({mode:'hybrid',liveDispatch:({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})),timeoutMs:5,maxAttempts:2,maxConcurrency:16});
 const fallback=await timeout.run({mission:'timeout fixture'});assert.equal(fallback.counts.localDeterministic,16);assert.ok(fallback.results.every(r=>r.fallbackReason==='timeout'));
 const localAttempts=new Map();const local=createSwarmOrchestrator({mode:'offline',maxAttempts:2,localWorker:async({role})=>{const n=(localAttempts.get(role.id)||0)+1;localAttempts.set(role.id,n);if(n===1)throw Error('local transient');return'local recovered';}});
 const localReport=await local.run({mission:'local retry'});assert.ok(localReport.results.every(r=>r.attempts===2));
});
test('cancellation stops queued and active work',async()=>{
 const swarm=createSwarmOrchestrator({mode:'online',liveDispatch:({signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(Error('cancelled'),{code:'cancelled'})),{once:true})),maxConcurrency:2});
 const handle=swarm.submit({mission:'cancel fixture'});setTimeout(()=>handle.cancel(),5);const report=await handle.wait();
 assert.equal(report.status,'cancelled');assert.ok(report.counts.cancelled>0);
});
test('console starts with 16 not-run roles and makes only explicit self-hosted requests',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','swarm16-console.html'),'utf8');
 assert.equal((html.match(/<tr><td>/g)||[]).length,16);assert.match(html,/no request until you press Run/i);
 assert.doesNotMatch(html,/https?:\/\/(?!127\.0\.0\.1)/i);assert.doesNotMatch(html,/<script[^>]+src=/i);assert.doesNotMatch(html,/<img[^>]+src=/i);assert.doesNotMatch(html,/id="mode"|id="concurrency"/);
 assert.match(html,/addEventListener\('click'/);
});
test('self-hosted server protects task intake and defaults to offline',async t=>{
 const {createServer}=require('../swarm16-server.cjs');const server=createServer({env:{HF_API_KEYS:'fixture-key'}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,health=await fetch(base+'/health').then(r=>r.json());
 assert.equal(health.rosterSize,16);assert.equal(health.mode,'offline');
 const denied=await fetch(base+'/v1/swarm16/run',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mission:'unauthorized'})});assert.equal(denied.status,401);
 const allowed=await fetch(base+'/v1/swarm16/run',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer fixture-key'},body:JSON.stringify({mission:'server fixture',mode:'online'})});
 assert.equal(allowed.status,200);const report=await allowed.json();assert.equal(report.mode,'offline');assert.equal(report.counts.completed,16);assert.equal(report.counts.liveLlm,0);assert.equal(report.counts.localDeterministic,16);
});
test('provider adapter waits for explicit dispatch before network access',async()=>{
 let calls=0;const dispatch=createConfiguredDispatcher({provider:'ollama',model:'local-model'},async url=>{calls++;assert.equal(url,'http://127.0.0.1:11434/api/chat');return{ok:true,json:async()=>({message:{content:'model output'}})};});
 assert.equal(calls,0);const result=await dispatch({messages:[{role:'user',content:'hello'}],signal:new AbortController().signal});
 assert.equal(calls,1);assert.equal(result.executionKind,'live_llm');assert.equal(result.provider,'ollama');
});
