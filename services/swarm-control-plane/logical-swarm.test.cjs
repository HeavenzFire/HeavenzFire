'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createLogicalSwarm}=require('./logical-swarm.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function fixture(){let time=1000000;return {swarm:createLogicalSwarm({maxLogicalWorkers:10000,shardCount:64,heartbeatTtlMs:90000,maxConcurrentInference:1,now:()=>time}),advance:n=>time+=n};}

test('registers ten thousand logical slots without claiming liveness or inference',()=>{
 const {swarm}=fixture();
 for(let i=0;i<10000;i++)swarm.register({workerId:'dots-'+i,kind:'dots',role:'specialist',backend:'ollama',brain:'qwen2.5:0.5b',capabilities:['reason']});
 const s=swarm.snapshot();assert.equal(s.logicalWorkersRegistered,10000);assert.equal(s.workerCounts.running,0);assert.equal(s.inferenceCalls,0);assert.equal(s.workerKinds.dots,10000);
});
test('shards logical identities deterministically',()=>{
 const {swarm}=fixture(),seen=new Set();
 for(let i=0;i<1000;i++)seen.add(swarm.register({workerId:'svc-'+i,kind:'service',role:'edge'}).shard);
 assert.ok(seen.size>1);assert.ok([...seen].every(n=>n>=0&&n<64));
});
test('requires heartbeat before claim and expires stale leases back to queue',()=>{
 const {swarm,advance}=fixture();
 swarm.register({workerId:'dot-a',kind:'dots',role:'analyst',backend:'ollama',brain:'qwen2.5:0.5b',capabilities:['read']});
 swarm.createTask({taskId:'task-1',idempotencyKey:'idem-1',targetKind:'dots',payloadSha256:hash('payload'),requiredCapabilities:['read']});
 assert.throws(()=>swarm.claimTask({workerId:'dot-a',taskId:'task-1'}),{code:'worker_not_live'});
 swarm.heartbeat({workerId:'dot-a'});swarm.claimTask({workerId:'dot-a',taskId:'task-1'});
 swarm.beginInference({slotId:'slot-stale',workerId:'dot-a',taskId:'task-1'});
 advance(91000);assert.equal(swarm.expireStale().expiredTasks,1);assert.equal(swarm.snapshot().taskCounts.queued,1);assert.equal(swarm.snapshot().activeInference,0);
});
test('counts only completed inference attributed to registered brain and lease',()=>{
 const {swarm}=fixture();swarm.register({workerId:'dot-a',kind:'dots',role:'analyst',backend:'ollama',brain:'qwen2.5:0.5b'});
 swarm.heartbeat({workerId:'dot-a'});swarm.createTask({taskId:'t',idempotencyKey:'k',targetKind:'dots',payloadSha256:hash('p')});
 const lease=swarm.claimTask({workerId:'dot-a',taskId:'t'});
 swarm.beginInference({slotId:'slot-1',workerId:'dot-a',taskId:'t'});
 const base={workerId:'dot-a',taskId:'t',model:'qwen2.5:0.5b',provider:'ollama',status:'completed',inputTokens:5,outputTokens:7,outputSha256:hash('out')};
 assert.throws(()=>swarm.recordInference({ ...base,eventId:'bad-brain',slotId:'slot-1',brain:'other'}),{code:'brain_attribution_mismatch'});
 assert.throws(()=>swarm.recordInference({ ...base,eventId:'queued',slotId:'slot-1',brain:'qwen2.5:0.5b',status:'queued'}),{code:'inference_not_completed'});
 const event=swarm.recordInference({...base,eventId:'ev-1',slotId:'slot-1',brain:'qwen2.5:0.5b'});
 assert.equal(event.calls,1);assert.equal(swarm.snapshot().inferenceCalls,1);
 assert.throws(()=>swarm.recordInference({...base,eventId:'ev-1',slotId:'slot-1',brain:'qwen2.5:0.5b'}),{code:'duplicate_inference_event'});
 assert.equal(swarm.completeTask({workerId:'dot-a',taskId:'t',leaseToken:lease.leaseToken,receiptId:'r-1'}).status,'completed');
});
test('enforces concurrency-one inference admission before model work starts',()=>{
 const {swarm}=fixture();
 for(const id of ['a','b']){swarm.register({workerId:id,kind:'dots',role:'analyst',backend:'ollama',brain:'brain-'+id});swarm.heartbeat({workerId:id});swarm.createTask({taskId:'t-'+id,idempotencyKey:'k-'+id,targetKind:'dots',payloadSha256:hash(id)});}
 swarm.claimTask({workerId:'a',taskId:'t-a'});swarm.claimTask({workerId:'b',taskId:'t-b'});
 swarm.beginInference({slotId:'slot-a',workerId:'a',taskId:'t-a'});
 assert.equal(swarm.snapshot().activeInference,1);
 assert.throws(()=>swarm.beginInference({slotId:'slot-b',workerId:'b',taskId:'t-b'}),{code:'inference_capacity'});
 const event=swarm.recordInference({eventId:'e-a',slotId:'slot-a',workerId:'a',taskId:'t-a',brain:'brain-a',model:'qwen2.5:0.5b',provider:'ollama',status:'completed',inputTokens:1,outputTokens:1,outputSha256:hash('a')});
 assert.equal(event.calls,1);assert.equal(swarm.snapshot().activeInference,0);
 swarm.beginInference({slotId:'slot-b',workerId:'b',taskId:'t-b'});
});
test('aborts failed inference without incrementing completed-call counters',()=>{
 const {swarm}=fixture();swarm.register({workerId:'dot-a',kind:'dots',role:'analyst',backend:'ollama',brain:'brain-a'});
 swarm.heartbeat({workerId:'dot-a'});swarm.createTask({taskId:'t',idempotencyKey:'k',targetKind:'dots',payloadSha256:hash('p')});swarm.claimTask({workerId:'dot-a',taskId:'t'});
 swarm.beginInference({slotId:'slot-abort',workerId:'dot-a',taskId:'t'});
 assert.equal(swarm.snapshot().activeInference,1);
 swarm.abortInference({slotId:'slot-abort',workerId:'dot-a',taskId:'t'});
 assert.equal(swarm.snapshot().activeInference,0);assert.equal(swarm.snapshot().inferenceCalls,0);
});
test('service workers complete service work but never count inference',()=>{
 const {swarm}=fixture();swarm.register({workerId:'edge-1',kind:'service',role:'edge-router',capabilities:['route']});
 swarm.heartbeat({workerId:'edge-1'});swarm.createTask({taskId:'edge-task',idempotencyKey:'edge-key',targetKind:'service',payloadSha256:hash('edge'),requiredCapabilities:['route']});
 const lease=swarm.claimTask({workerId:'edge-1',taskId:'edge-task'});
 assert.throws(()=>swarm.beginInference({slotId:'bad-slot',workerId:'edge-1',taskId:'edge-task'}),{code:'service_worker_cannot_infer'});
 swarm.completeTask({workerId:'edge-1',taskId:'edge-task',leaseToken:lease.leaseToken});assert.equal(swarm.snapshot().inferenceCalls,0);
});
test('prevents identity mutation and idempotency collision',()=>{
 const {swarm}=fixture();swarm.register({workerId:'svc-a',kind:'service',role:'edge'});
 assert.throws(()=>swarm.register({workerId:'svc-a',kind:'dots',role:'analyst',backend:'ollama',brain:'x'}),{code:'worker_identity_conflict'});
 swarm.createTask({taskId:'t1',idempotencyKey:'same',targetKind:'service',payloadSha256:hash('a')});
 assert.throws(()=>swarm.createTask({taskId:'t2',idempotencyKey:'same',targetKind:'service',payloadSha256:hash('b')}),{code:'idempotency_conflict'});
});
test('Dots task cannot complete without completed named inference evidence',()=>{
 const {swarm}=fixture();swarm.register({workerId:'dot-a',kind:'dots',role:'analyst',backend:'ollama',brain:'brain-a'});
 swarm.heartbeat({workerId:'dot-a'});swarm.createTask({taskId:'t',idempotencyKey:'k',targetKind:'dots',payloadSha256:hash('p')});
 const lease=swarm.claimTask({workerId:'dot-a',taskId:'t'});
 assert.throws(()=>swarm.completeTask({workerId:'dot-a',taskId:'t',leaseToken:lease.leaseToken}),{code:'missing_inference_evidence'});
});
test('registry capacity fails closed',()=>{
 const swarm=createLogicalSwarm({maxLogicalWorkers:1,now:()=>1});swarm.register({workerId:'one',kind:'service',role:'edge'});
 assert.throws(()=>swarm.register({workerId:'two',kind:'service',role:'edge'}),{code:'registry_capacity'});
});
test('heartbeat clock skew is rejected',()=>{
 const {swarm}=fixture();swarm.register({workerId:'svc',kind:'service',role:'edge'});
 assert.throws(()=>swarm.heartbeat({workerId:'svc',observedAt:999999999}),{code:'heartbeat_clock_skew'});
});

test('requeues an expired task lease even while its worker heartbeat remains fresh',()=>{const {swarm,advance}=fixture();swarm.register({workerId:'dot-lease',kind:'dots',role:'analyst',backend:'ollama',brain:'brain-lease'});swarm.heartbeat({workerId:'dot-lease'});swarm.createTask({taskId:'lease-expiry',idempotencyKey:'lease-expiry-key',targetKind:'dots',payloadSha256:hash('lease-expiry')});swarm.claimTask({workerId:'dot-lease',taskId:'lease-expiry'});advance(90001);swarm.heartbeat({workerId:'dot-lease'});assert.equal(swarm.expireStale().expiredTasks,1);assert.equal(swarm.snapshot().taskCounts.queued,1);assert.equal(swarm.snapshot().activeInference,0);assert.equal(swarm.snapshot().workerCounts.idle,1);});
test('registers and heartbeats every logical gate size without counting inference',()=>{for(const size of [16,144,1000,10000]){const {swarm}=fixture();for(let i=0;i<size;i++){const workerId=`gate-${size}-${i}`;swarm.register({workerId,kind:'service',role:'heartbeat-probe'});swarm.heartbeat({workerId});}const s=swarm.snapshot();assert.equal(s.logicalWorkersRegistered,size);assert.equal(s.workerCounts.idle,size);assert.equal(s.inferenceCalls,0);}});
