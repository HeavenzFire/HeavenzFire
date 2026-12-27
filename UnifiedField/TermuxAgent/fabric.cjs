'use strict';
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path'), crypto=require('node:crypto');
const {readSystemResources,calculateCapacity,MiB}=require('../../shared/runtime/capacity-governor.cjs');
const LOOPBACK=new Set(['127.0.0.1','localhost','::1','[::1]']);
const { assertLoopbackUrl, strictLocalOnly } = require('../EgressGateway/strict-local-policy.cjs');
const TRANSITIONS={queued:new Set(['running','failed']),running:new Set(['succeeded','failed']),succeeded:new Set(),failed:new Set(['queued'])};
const RESERVED_EVENT_FIELDS=new Set(['eventId','taskId','state','at']);
function validateBackendEndpoint(value,remoteHosts=[]){
 let u; try{u=new URL(value)}catch{throw Error('Backend endpoint must be a valid URL')}
 if(u.username||u.password||u.search||u.hash)throw Error('Backend endpoint cannot contain credentials, query, or fragment');
 if(strictLocalOnly())assertLoopbackUrl(value,'termux_backend');
 const local=u.protocol==='http:'&&LOOPBACK.has(u.hostname), remote=!strictLocalOnly()&&u.protocol==='https:'&&remoteHosts.includes(u.hostname.toLowerCase());
 if(!local&&!remote)throw Error('Backend must use loopback HTTP or an explicitly allowlisted HTTPS host');
 return u;
}
class RuntimeRegistry{
 constructor({remoteHosts=[],fetchImpl=fetch,probeTimeoutMs=2500}={}){this.remoteHosts=remoteHosts.map(x=>String(x).toLowerCase());this.fetch=fetchImpl;this.probeTimeoutMs=probeTimeoutMs;this.backends=new Map()}
 register(input){
  if(!input||typeof input.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(input.id))throw Error('Backend id is invalid');
  if(this.backends.has(input.id))throw Error('Backend already registered: '+input.id);
  const url=validateBackendEndpoint(input.endpoint,this.remoteHosts),priority=input.priority??100,maxParallel=input.maxParallel??1;
  if(!Number.isInteger(priority)||priority<0||priority>10000)throw Error('Backend priority must be 0..10000');
  if(!Number.isInteger(maxParallel)||maxParallel<1||maxParallel>64)throw Error('Backend maxParallel must be 1..64');
  const b={id:input.id,endpoint:url.origin,kind:LOOPBACK.has(url.hostname)?'local':'remote',model:String(input.model||'unknown-model'),capabilities:Array.isArray(input.capabilities)?[...new Set(input.capabilities)]:['chat'],priority,maxParallel,state:'unknown',lastCheckedAt:null,lastError:null};
  if(!b.capabilities.includes('chat'))throw Error('Backend must advertise chat capability');
  this.backends.set(b.id,b);return {...b,capabilities:[...b.capabilities]};
 }
 get(id){const b=this.backends.get(id);return b?{...b,capabilities:[...b.capabilities]}:null}
 list(){return [...this.backends.values()].map(b=>({...b,capabilities:[...b.capabilities]})).sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id))}
 async probe(id){
  const b=this.backends.get(id);if(!b)throw Error('Unknown backend: '+id);
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),this.probeTimeoutMs);
  try{const r=await this.fetch(new URL('/health',b.endpoint),{method:'GET',redirect:'error',signal:c.signal});if(!r.ok)throw Error('health_http_'+r.status);b.state='healthy';b.lastError=null}
  catch(e){b.state='unhealthy';b.lastError=e.name==='AbortError'?'health_timeout':String(e.message||e)}
  finally{clearTimeout(timer)}
  b.lastCheckedAt=new Date().toISOString();return this.get(id);
 }
 async probeAll(){return Promise.all(this.list().map(b=>this.probe(b.id)))}
 healthy(capability='chat'){return this.list().filter(b=>b.state==='healthy'&&b.capabilities.includes(capability))}
}
async function readResourceSnapshot({meminfoPath='/proc/meminfo',statfs=fs.statfs,home=os.homedir(),loadavg=os.loadavg}={}){
 const base=readSystemResources();
 const s={...base,load1m:base.cpuLoad1m,memory:{totalBytes:base.totalMemoryBytes,availableBytes:base.availableMemoryBytes,freeBytes:null,swapFreeBytes:null},storage:null};
 try{
  const raw=await fs.readFile(meminfoPath,'utf8');
  const v=Object.fromEntries([...raw.matchAll(/^(\w+):\s+(\d+)\s+kB$/gm)].map(m=>[m[1],Number(m[2])*1024]));
  s.memory={totalBytes:v.MemTotal??s.memory.totalBytes,availableBytes:v.MemAvailable??s.memory.availableBytes,freeBytes:v.MemFree??null,swapFreeBytes:v.SwapFree??null};
 }catch{}
 if(process.platform!=='win32'&&typeof loadavg==='function'){
  const value=loadavg()[0];
  s.load1m=Number.isFinite(value)?value:null;
 }
 try{const x=await statfs(home);s.storage={totalBytes:Number(x.blocks)*Number(x.bsize),availableBytes:Number(x.bavail)*Number(x.bsize)}}
 catch{s.storage={totalBytes:null,availableBytes:null}}
 return s;
}
class TaskLedger{
 constructor(file){this.file=path.resolve(file);this.events=[];this.states=new Map();this.loaded=false;this.poisoned=false;this.writeQueue=Promise.resolve()}
 async open(){
  if(this.loaded)return this;this.events=[];this.states.clear();await fs.mkdir(path.dirname(this.file),{recursive:true});let raw='';
  try{raw=await fs.readFile(this.file,'utf8')}catch(e){if(e.code!=='ENOENT')throw e}
  const lastNewline=raw.lastIndexOf('\n');
  if(raw.length&&lastNewline!==raw.length-1){
   const complete=lastNewline<0?'':raw.slice(0,lastNewline+1);
   await fs.truncate(this.file,Buffer.byteLength(complete,'utf8'));
   raw=complete;
  }
  const lines=raw.split('\n');if(lines.length&&lines[lines.length-1]==='')lines.pop();
  for(const line of lines){if(!line)continue;let event;try{event=JSON.parse(line)}catch{throw Error('Ledger contains a malformed complete event')}this._apply(event)}
  this.loaded=true;this.poisoned=false;return this;
 }
 _validate(event){
  if(!event||typeof event.taskId!=='string'||!TRANSITIONS[event.state])throw Error('Invalid ledger event');
  const previous=this.states.get(event.taskId);
  if(!previous){if(event.state!=='queued')throw Error('First task event must be queued')}
  else if(!TRANSITIONS[previous.state].has(event.state))throw Error('Invalid task transition: '+previous.state+' -> '+event.state);
 }
 _apply(event){this._validate(event);this.states.set(event.taskId,event);this.events.push(event);return event}
 async append(taskId,state,details={}){
  const operation=this.writeQueue.then(async()=>{
   if(!this.loaded||this.poisoned)await this.open();
   if(!details||typeof details!=='object'||Array.isArray(details))throw Error('Ledger event details must be an object');
   for(const key of RESERVED_EVENT_FIELDS)if(Object.prototype.hasOwnProperty.call(details,key))throw Error('Ledger event details cannot override '+key);
   const event={...details,eventId:crypto.randomUUID(),taskId,state,at:new Date().toISOString()};
   this._validate(event);
   try{await fs.appendFile(this.file,JSON.stringify(event)+'\n',{encoding:'utf8',mode:0o600})}
   catch(error){this.poisoned=true;this.loaded=false;throw error}
   this._apply(event);
   return event;
  });
  this.writeQueue=operation.catch(()=>{});
  return operation;
 }
 async create(taskId,input={}){
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(taskId))throw Error('Invalid task id');
  if(this.states.has(taskId))throw Error('Task already exists: '+taskId);
  return this.append(taskId,'queued',{input});
 }
 async transition(taskId,state,details={}){if(!this.states.has(taskId))throw Error('Unknown task: '+taskId);return this.append(taskId,state,details)}
 get(id){return this.states.get(id)||null}
 list(){return [...this.states.values()]}
 async recoverRunning(){if(!this.loaded)await this.open();const out=[];for(const t of this.list())if(t.state==='running')out.push(await this.transition(t.taskId,'failed',{error:'process_interrupted',recoverable:true}));return out}
}
async function invokeChat(backend,prompt,{fetchImpl=fetch,timeoutMs=60000}={}){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),timeoutMs);
 try{
  const r=await fetchImpl(new URL('/v1/chat/completions',backend.endpoint),{method:'POST',redirect:'error',signal:c.signal,headers:{'content-type':'application/json'},body:JSON.stringify({model:backend.model,stream:false,messages:[{role:'system',content:'You are a bounded analysis worker. Do not claim external tool use or verification.'},{role:'user',content:prompt}]})});
  if(!r.ok)throw Error('inference_http_'+r.status);const p=await r.json(),a=p?.choices?.[0]?.message?.content;
  if(typeof a!=='string'||!a.trim())throw Error('inference_empty_response');return a.trim();
 }catch(e){if(e.name==='AbortError')throw Error('inference_timeout');throw e}finally{clearTimeout(timer)}
}
class FabricScheduler{
 constructor({registry,ledger,resourceProvider=readResourceSnapshot,invoke=invokeChat,reserveMemoryMB=512,memoryPerTaskMB=256,maxParallel=16,timeoutMs=60000}={}){
  if(!registry||!ledger)throw Error('Scheduler requires registry and ledger');
  if(!Number.isFinite(reserveMemoryMB)||reserveMemoryMB<0||!Number.isFinite(memoryPerTaskMB)||memoryPerTaskMB<=0)throw Error('Memory limits must be finite and reserve/task estimates must be valid');
  if(!Number.isInteger(maxParallel)||maxParallel<1||maxParallel>16)throw Error('maxParallel must be 1..16');
  this.registry=registry;this.ledger=ledger;this.resourceProvider=resourceProvider;this.invoke=invoke;this.reserveMemoryMB=reserveMemoryMB;this.memoryPerTaskMB=memoryPerTaskMB;this.maxParallel=maxParallel;this.timeoutMs=timeoutMs;this.activeWorkers=0;
 }
 _capacityFromSnapshot(requested,healthy,snapshot,reserve=false){
  const backendSlots=healthy.reduce((sum,b)=>sum+b.maxParallel,0);
  const plan=calculateCapacity({
   resources:{cpuCount:snapshot.cpuCount||Math.max(1,os.cpus().length),availableMemoryBytes:snapshot.memory?.availableBytes,totalMemoryBytes:snapshot.memory?.totalBytes,cpuLoad1m:snapshot.load1m,capturedAt:snapshot.capturedAt,platform:snapshot.platform},
   requestedWorkers:requested,
   maxWorkers:this.maxParallel,
   backendSlots,
   activeWorkers:this.activeWorkers,
   reserveMemoryBytes:Math.round(this.reserveMemoryMB*MiB),
   memoryPerWorkerBytes:Math.round(this.memoryPerTaskMB*MiB),
   workloadClass:'io'
  });
  const grantedWorkers=plan.grantedWorkers;
  if(reserve)this.activeWorkers+=grantedWorkers;
  let released=false;
  return {...plan,snapshot,parallelism:grantedWorkers,memorySlots:plan.memory.slots,backendSlots,release:()=>{
   if(released)return;
   released=true;
   if(reserve)this.activeWorkers=Math.max(0,this.activeWorkers-grantedWorkers);
  }};
 }
 async capacity(requested,healthy=this.registry.healthy()){
  const snapshot=await this.resourceProvider();
  return this._capacityFromSnapshot(requested,healthy,snapshot,false);
 }
 async reserveCapacity(requested,healthy=this.registry.healthy()){
  const snapshot=await this.resourceProvider();
  return this._capacityFromSnapshot(requested,healthy,snapshot,true);
 }
 async run(tasks,{parallelism=4}={}){
  if(!Array.isArray(tasks)||tasks.length<1||tasks.length>64)throw Error('Provide 1..64 tasks');
  if(!Number.isInteger(parallelism)||parallelism<1||parallelism>16)throw Error('parallelism must be 1..16');
  const ids=new Set();for(const t of tasks){if(!t||typeof t.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(t.id)||ids.has(t.id))throw Error('Task ids must be valid and unique');if(typeof t.prompt!=='string'||!t.prompt.trim()||t.prompt.length>8000)throw Error('Task prompt must contain 1..8000 characters');ids.add(t.id)}
  await this.ledger.open();const backends=this.registry.healthy();
  for(const t of tasks)if(this.ledger.get(t.id))throw Error('Task already exists: '+t.id);
  for(const t of tasks)await this.ledger.create(t.id,{prompt:t.prompt});
  const cap=await this.reserveCapacity(parallelism,backends);
  const results=new Array(tasks.length);let next=0;
  const active=new Map(backends.map(b=>[b.id,0])),waiters=new Set();
  const acquire=async(excluded=new Set())=>{
   while(true){
    const backend=backends.find(b=>!excluded.has(b.id)&&active.get(b.id)<b.maxParallel);
    if(backend){
     active.set(backend.id,active.get(backend.id)+1);
     let released=false;
     return {backend,release:()=>{
      if(released)return;
      released=true;
      active.set(backend.id,active.get(backend.id)-1);
      for(const wake of waiters)wake();
      waiters.clear();
     }};
    }
    if(backends.every(b=>excluded.has(b.id)))return null;
    await new Promise(resolve=>waiters.add(resolve));
   }
  };
  const worker=async()=>{
   while(true){
    const i=next++;if(i>=tasks.length)return;
    const t=tasks[i],startedAt=new Date().toISOString(),started=Date.now();
    if(cap.parallelism===0){
     const error=!backends.length?'no_healthy_backend':cap.reason==='insufficient_memory_headroom'?'insufficient_memory_headroom':cap.reason==='capacity_reserved'?'capacity_reserved':'no_backend_capacity';
     await this.ledger.transition(t.id,'failed',{error,durationMs:0});
     results[i]={id:t.id,status:'failed',error,durationMs:0};continue;
    }
    await this.ledger.transition(t.id,'running',{startedAt});let answer,selected,errors=[];
    const attempted=new Set();
    while(attempted.size<backends.length){
     const lease=await acquire(attempted);
     if(!lease)break;
     const b=lease.backend;attempted.add(b.id);
     try{answer=await this.invoke(b,t.prompt,{timeoutMs:this.timeoutMs});selected=b;break}
     catch(e){errors.push({backendId:b.id,error:String(e.message||e)})}
     finally{lease.release()}
    }
    if(selected){const d={backendId:selected.id,model:selected.model,durationMs:Date.now()-started};await this.ledger.transition(t.id,'succeeded',d);results[i]={id:t.id,status:'succeeded',...d,answer,failoverErrors:errors}}
    else{const error=backends.length?'all_backends_failed':'no_healthy_backend';await this.ledger.transition(t.id,'failed',{error,attempts:errors,durationMs:Date.now()-started});results[i]={id:t.id,status:'failed',error,attempts:errors,durationMs:Date.now()-started}}
   }
  };
  try {
   await Promise.all(Array.from({length:Math.max(1,Math.min(cap.parallelism,tasks.length))},worker));
  } finally { cap.release(); }
  return {schema:'heavenzfire.inference-fabric-run.v1',runId:crypto.randomUUID(),finishedAt:new Date().toISOString(),requestedParallelism:parallelism,effectiveParallelism:Math.min(cap.parallelism,tasks.length),capacity:{memorySlots:cap.memorySlots,backendSlots:cap.backendSlots,availableMemoryBytes:cap.snapshot.memory?.availableBytes??null},backends:backends.map(b=>({id:b.id,model:b.model,kind:b.kind})),taskCount:results.length,succeeded:results.filter(x=>x.status==='succeeded').length,failed:results.filter(x=>x.status==='failed').length,results};
 }
}
module.exports={RuntimeRegistry,readResourceSnapshot,TaskLedger,FabricScheduler,invokeChat,validateBackendEndpoint,TRANSITIONS};
