'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {RuntimeRegistry,TaskLedger,FabricScheduler,validateBackendEndpoint,readResourceSnapshot}=require('./fabric.cjs');
async function tempLedger(t){const d=await fs.mkdtemp(path.join(os.tmpdir(),'hf-fabric-'));t.after(()=>fs.rm(d,{recursive:true,force:true}));return new TaskLedger(path.join(d,'tasks.jsonl'))}
const ok=async()=>({ok:true,json:async()=>({})});
test('registration enforces loopback and explicit HTTPS allowlist',()=>{assert.throws(()=>validateBackendEndpoint('http://192.168.1.2'));assert.throws(()=>validateBackendEndpoint('https://provider.example'));assert.equal(validateBackendEndpoint('https://provider.example',['provider.example']).hostname,'provider.example');const r=new RuntimeRegistry();assert.equal(r.register({id:'phone',endpoint:'http://127.0.0.1:8080'}).kind,'local');assert.throws(()=>r.register({id:'phone',endpoint:'http://127.0.0.1:8081'}),/already registered/)});
test('health probe records healthy and unhealthy backend state',async()=>{let up=true;const r=new RuntimeRegistry({fetchImpl:async()=>up?ok():({ok:false,status:503})});r.register({id:'local',endpoint:'http://127.0.0.1:8080'});assert.equal((await r.probe('local')).state,'healthy');up=false;const b=await r.probe('local');assert.equal(b.state,'unhealthy');assert.match(b.lastError,/503/)});
test('ledger persists, recovers interrupted work, and rejects invalid transitions',async t=>{const l=await tempLedger(t);await l.open();await l.create('task-1',{prompt:'x'});await l.transition('task-1','running');await assert.rejects(l.transition('task-1','queued'),/Invalid task transition/);const reopened=new TaskLedger(l.file);await reopened.open();const recovered=await reopened.recoverRunning();assert.equal(recovered[0].state,'failed');assert.equal(recovered[0].error,'process_interrupted');await assert.rejects(reopened.create('task-1'),/already exists/)});
test('ledger rejects metadata that attempts to override event identity or lifecycle',async t=>{const l=await tempLedger(t);await l.open();await assert.rejects(l.append('safe','queued',{taskId:'forged'}),/cannot override taskId/);await l.create('safe');await assert.rejects(l.transition('safe','running',{state:'succeeded'}),/cannot override state/);assert.equal(l.get('safe').state,'queued')});
test('ledger serializes concurrent appends while reopening after a failed write',async t=>{const l=await tempLedger(t);await l.open();await l.create('first');await l.create('second');const original=fs.appendFile;let injected=false;fs.appendFile=async(file,data,options)=>{if(!injected){injected=true;await original(file,data.slice(0,Math.max(1,Math.floor(data.length/2))),options);throw Error('injected_partial_write')}return original(file,data,options)};let results;try{results=await Promise.allSettled([l.transition('first','running'),l.transition('second','running')])}finally{fs.appendFile=original}assert.equal(results[0].status,'rejected');assert.equal(results[1].status,'fulfilled');assert.equal(l.get('first').state,'queued');assert.equal(l.get('second').state,'running');const reopened=new TaskLedger(l.file);await reopened.open();assert.equal(reopened.get('first').state,'queued');assert.equal(reopened.get('second').state,'running')});
test('scheduler rejects a batch with an existing later task before creating earlier tasks',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'local',endpoint:'http://127.0.0.1:8080'});await r.probeAll();await ledger.create('already-exists');const s=new FabricScheduler({registry:r,ledger,resourceProvider:async()=>({memory:{availableBytes:2e9}})});await assert.rejects(s.run([{id:'new-task',prompt:'new'},{id:'already-exists',prompt:'duplicate'}]),/already exists/);assert.equal(ledger.get('new-task'),null);assert.equal(ledger.get('already-exists').state,'queued')});
test('scheduler reports no healthy backend distinctly from memory pressure',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry();r.register({id:'unprobed',endpoint:'http://127.0.0.1:8080'});const s=new FabricScheduler({registry:r,ledger,resourceProvider:async()=>({memory:{availableBytes:2e9}})});const report=await s.run([{id:'no-backend',prompt:'work'}]);assert.equal(report.effectiveParallelism,0);assert.equal(report.results[0].error,'no_healthy_backend');assert.equal(ledger.get('no-backend').state,'failed')});
test('ledger recovers a partial write before the next append',async t=>{const l=await tempLedger(t);await l.open();await l.create('existing');const original=fs.appendFile;fs.appendFile=async(file,data,options)=>{await original(file,data.slice(0,Math.max(1,Math.floor(data.length/2))),options);throw Error('injected_partial_write')};try{await assert.rejects(l.transition('existing','running'),/injected_partial_write/);assert.equal(l.get('existing').state,'queued')}finally{fs.appendFile=original}await l.transition('existing','running');const reopened=new TaskLedger(l.file);await reopened.open();assert.equal(reopened.get('existing').state,'running')});
test('scheduler fails over and records durable evidence',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'primary',endpoint:'http://127.0.0.1:8081',priority:1});r.register({id:'backup',endpoint:'http://127.0.0.1:8082',priority:2});await r.probeAll();const calls=[];const s=new FabricScheduler({registry:r,ledger,reserveMemoryMB:100,memoryPerTaskMB:100,resourceProvider:async()=>({memory:{availableBytes:1024**3}}),invoke:async b=>{calls.push(b.id);if(b.id==='primary')throw Error('primary_down');return 'backup response'}});const report=await s.run([{id:'one',prompt:'hello'}],{parallelism:8});assert.equal(report.succeeded,1);assert.equal(report.results[0].backendId,'backup');assert.deepEqual(calls,['primary','backup']);assert.equal(ledger.get('one').state,'succeeded');assert.equal(ledger.get('one').backendId,'backup')});
test('scheduler caps concurrency from RAM headroom',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'local',endpoint:'http://127.0.0.1:8080',maxParallel:16});await r.probeAll();let active=0,peak=0;const s=new FabricScheduler({registry:r,ledger,reserveMemoryMB:512,memoryPerTaskMB:256,resourceProvider:async()=>({memory:{availableBytes:1024*1024*1024}}),invoke:async()=>{active++;peak=Math.max(peak,active);await new Promise(x=>setTimeout(x,5));active--;return'ok'}});const tasks=Array.from({length:6},(_,i)=>({id:'t'+i,prompt:'work'}));const report=await s.run(tasks,{parallelism:16});assert.equal(report.effectiveParallelism,2);assert.equal(peak,2);assert.equal(report.succeeded,6)});
test('scheduler refuses to dispatch when memory headroom is below reserve',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'local',endpoint:'http://127.0.0.1:8080'});await r.probeAll();let invoked=0;const s=new FabricScheduler({registry:r,ledger,reserveMemoryMB:512,memoryPerTaskMB:256,resourceProvider:async()=>({memory:{availableBytes:128*1024*1024}}),invoke:async()=>{invoked++;return'ok'}});const report=await s.run([{id:'low-memory',prompt:'work'}]);assert.equal(report.effectiveParallelism,0);assert.equal(report.results[0].error,'insufficient_memory_headroom');assert.equal(invoked,0);assert.equal(ledger.get('low-memory').state,'failed')});
test('scheduler enforces each backend concurrency limit during failover',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'primary',endpoint:'http://127.0.0.1:8081',priority:1,maxParallel:1});r.register({id:'backup',endpoint:'http://127.0.0.1:8082',priority:2,maxParallel:1});await r.probeAll();let backupActive=0,backupPeak=0;const s=new FabricScheduler({registry:r,ledger,reserveMemoryMB:0,memoryPerTaskMB:1,resourceProvider:async()=>({memory:{availableBytes:1024**3}}),invoke:async b=>{if(b.id==='primary')throw Error('primary_down');backupActive++;backupPeak=Math.max(backupPeak,backupActive);await new Promise(x=>setTimeout(x,5));backupActive--;return'ok'}});const tasks=Array.from({length:5},(_,i)=>({id:'failover-'+i,prompt:'work'}));const report=await s.run(tasks,{parallelism:8});assert.equal(report.succeeded,5);assert.equal(backupPeak,1)});
test('all backend failures are persisted',async t=>{const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});r.register({id:'local',endpoint:'http://127.0.0.1:8080'});await r.probeAll();const s=new FabricScheduler({registry:r,ledger,resourceProvider:async()=>({memory:{availableBytes:2e9}}),invoke:async()=>{throw Error('offline')}});const report=await s.run([{id:'offline-task',prompt:'x'}]);assert.equal(report.failed,1);assert.equal(report.results[0].error,'all_backends_failed');assert.equal(ledger.get('offline-task').state,'failed')});
test('scheduler uses a free lower-priority backend while the preferred backend is saturated',{timeout:2000},async t=>{
 const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});
 r.register({id:'primary',endpoint:'http://127.0.0.1:8081',priority:1,maxParallel:1});
 r.register({id:'backup',endpoint:'http://127.0.0.1:8082',priority:2,maxParallel:1});
 await r.probeAll();
 let releasePrimary,markPrimaryStarted,markBackupStarted;
 const primaryGate=new Promise(resolve=>{releasePrimary=resolve});
 const primaryStarted=new Promise(resolve=>{markPrimaryStarted=resolve});
 const backupStarted=new Promise(resolve=>{markBackupStarted=resolve});
 const s=new FabricScheduler({registry:r,ledger,reserveMemoryMB:0,memoryPerTaskMB:1,resourceProvider:async()=>({memory:{availableBytes:1024**3}}),invoke:async b=>{
  if(b.id==='primary'){markPrimaryStarted();await primaryGate;return 'primary response'}
  markBackupStarted();return 'backup response';
 }});
 const run=s.run([{id:'primary-task',prompt:'first'},{id:'backup-task',prompt:'second'}],{parallelism:2});
 await primaryStarted;
 await Promise.race([backupStarted,new Promise((_,reject)=>setTimeout(()=>reject(Error('free backup backend was not scheduled')),500))]);
 releasePrimary();
 const report=await run;
 assert.equal(report.succeeded,2);
 assert.equal(report.effectiveParallelism,2);
 assert.equal(report.results[1].backendId,'backup');
});
test('resource monitor returns device telemetry shape',async()=>{const s=await readResourceSnapshot();assert.ok(Number.isInteger(s.cpuCount)&&s.cpuCount>0);assert.ok(s.memory&&'availableBytes'in s.memory);assert.ok(s.storage&&'availableBytes'in s.storage)});
test('ledger truncates an incomplete trailing append before accepting new events',async t=>{const l=await tempLedger(t);await l.open();await l.create('durable',{prompt:'ok'});await fs.appendFile(l.file,'{\\"taskId\\":\\"torn\\"');const reopened=new TaskLedger(l.file);await reopened.open();await reopened.create('after-recovery',{prompt:'safe'});const verified=new TaskLedger(l.file);await verified.open();assert.equal(verified.get('durable').state,'queued');assert.equal(verified.get('after-recovery').state,'queued');assert.equal(verified.get('torn'),null)});


test('concurrent fabric runs share capacity reservations and reject overbooking',async t=>{
 const ledger=await tempLedger(t),r=new RuntimeRegistry({fetchImpl:async()=>ok()});
 r.register({id:'local',endpoint:'http://127.0.0.1:8080',maxParallel:4});
 await r.probeAll();
 let markStarted;
 const started=new Promise(resolve=>{markStarted=resolve});
 const scheduler=new FabricScheduler({
  registry:r,
  ledger,
  reserveMemoryMB:512,
  memoryPerTaskMB:256,
  resourceProvider:async()=>({cpuCount:8,memory:{availableBytes:768*1024*1024}}),
  invoke:async()=>{markStarted();await new Promise(resolve=>setTimeout(resolve,25));return'ok'}
 });
 const first=scheduler.run([{id:'capacity-first',prompt:'first'}],{parallelism:4});
 await started;
 const second=await scheduler.run([{id:'capacity-second',prompt:'second'}],{parallelism:4});
 assert.equal(second.effectiveParallelism,0);
 assert.equal(second.results[0].error,'capacity_reserved');
 await first;
 assert.equal(scheduler.activeWorkers,0);
});
