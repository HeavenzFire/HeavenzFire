'use strict';

const crypto = require('node:crypto');
const WORKER_KINDS = Object.freeze(['dots', 'service']);
const WORKER_STATES = Object.freeze(['registered', 'idle', 'running', 'stale', 'blocked', 'disabled']);
const TASK_STATES = Object.freeze(['queued', 'leased', 'completed', 'failed', 'cancelled']);
function fail(code, message) { return Object.assign(new Error(message), { code }); }
function integer(v, n, min, max) { if (!Number.isSafeInteger(v) || v < min || v > max) throw fail('invalid_' + n, n + ' out of range'); return v; }
function text(v, n, max=200) { if (typeof v !== 'string' || !v.trim() || v.length > max) throw fail('invalid_' + n, n + ' invalid'); return v.trim(); }
function digest(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function stableShard(key, count) { return Number.parseInt(digest(key).slice(0,8),16) % count; }
function createLogicalSwarm(options={}) {
  const maxLogicalWorkers=integer(options.maxLogicalWorkers??10000,'maxLogicalWorkers',1,1000000);
  const shardCount=integer(options.shardCount??64,'shardCount',1,4096);
  const heartbeatTtlMs=integer(options.heartbeatTtlMs??90000,'heartbeatTtlMs',1000,3600000);
  const maxConcurrentInference=integer(options.maxConcurrentInference??1,'maxConcurrentInference',1,1024);
  const now=typeof options.now==='function'?options.now:Date.now;
  const workers=new Map(), tasks=new Map(), idempotency=new Map(), inferenceEvents=new Map(), inferenceSlots=new Map();
  let activeInference=0;
  function snapWorker(w){ return {...w,capabilities:[...w.capabilities]}; }
  function register(input) {
    if (!input || typeof input!=='object') throw fail('invalid_worker','worker payload required');
    const workerId=text(input.workerId,'workerId',128), kind=input.kind, role=text(input.role,'role',80);
    if (!WORKER_KINDS.includes(kind)) throw fail('invalid_kind','kind must be dots or service');
    const old=workers.get(workerId);
    if (old) { if(old.kind!==kind||old.role!==role) throw fail('worker_identity_conflict','worker identity immutable'); return snapWorker(old); }
    if(workers.size>=maxLogicalWorkers) throw fail('registry_capacity','logical worker capacity reached');
    const w={workerId,kind,role,shard:stableShard(workerId,shardCount),backend:kind==='dots'?text(input.backend,'backend',80):'edge-service',
      brain:kind==='dots'?text(input.brain,'brain',100):null,
      capabilities:Array.isArray(input.capabilities)?[...new Set(input.capabilities.map(v=>text(v,'capability',80)))].sort():[],
      status:'registered',registeredAt:new Date(now()).toISOString(),heartbeatAt:null,leaseUntil:null,currentTaskId:null,lastInferenceAt:null};
    workers.set(workerId,w); return snapWorker(w);
  }
  function heartbeat(input) {
    const w=workers.get(text(input?.workerId,'workerId',128)); if(!w) throw fail('worker_not_found','worker not registered');
    const ts=Number.isSafeInteger(input.observedAt)?input.observedAt:now();
    if(ts>now()+300000||ts<now()-3600000) throw fail('heartbeat_clock_skew','heartbeat timestamp outside accepted window');
    w.heartbeatAt=new Date(ts).toISOString();
    if(w.status!=='blocked'&&w.status!=='disabled') w.status=w.currentTaskId?'running':'idle';
    return snapWorker(w);
  }
  function createTask(input) {
    if(!input||typeof input!=='object') throw fail('invalid_task','task payload required');
    const taskId=text(input.taskId,'taskId',128), key=text(input.idempotencyKey,'idempotencyKey',160);
    if(idempotency.has(key)){if(idempotency.get(key)!==taskId) throw fail('idempotency_conflict','key belongs to another task'); return {...tasks.get(taskId)};}
    if(tasks.has(taskId)) throw fail('task_exists','task exists');
    if(!WORKER_KINDS.includes(input.targetKind)) throw fail('invalid_target_kind','targetKind must be dots or service');
    const payloadSha256=text(input.payloadSha256,'payloadSha256',64);
    if(!/^[a-f0-9]{64}$/.test(payloadSha256)) throw fail('invalid_payload_hash','payload hash invalid');
    const task={taskId,idempotencyKey:key,targetKind:input.targetKind,requiredCapabilities:Array.isArray(input.requiredCapabilities)?[...new Set(input.requiredCapabilities.map(v=>text(v,'capability',80)))].sort():[],
      payloadSha256,status:'queued',createdAt:new Date(now()).toISOString(),assignedWorkerId:null,completedAt:null,inferenceEventId:null,receiptId:null};
    tasks.set(taskId,task); idempotency.set(key,taskId); return {...task,requiredCapabilities:[...task.requiredCapabilities]};
  }
  function claimTask(input) {
    const w=workers.get(text(input?.workerId,'workerId',128)), t=tasks.get(text(input?.taskId,'taskId',128));
    if(!w) throw fail('worker_not_found','worker not registered'); if(!t) throw fail('task_not_found','task not registered');
    if(t.status!=='queued') throw fail('task_not_queued','task not queued');
    if(w.kind!==t.targetKind) throw fail('worker_kind_mismatch','worker kind mismatch');
    if(!w.heartbeatAt||now()-Date.parse(w.heartbeatAt)>heartbeatTtlMs) throw fail('worker_not_live','fresh heartbeat required');
    if(['blocked','disabled'].includes(w.status)||w.currentTaskId) throw fail('worker_unavailable','worker unavailable');
    if(t.requiredCapabilities.some(c=>!w.capabilities.includes(c))) throw fail('capability_mismatch','missing capability');
    const token=crypto.randomBytes(24).toString('hex');
    t.status='leased';t.assignedWorkerId=w.workerId;t.leaseTokenHash=digest(token);t.leaseUntil=new Date(now()+heartbeatTtlMs).toISOString();
    w.currentTaskId=t.taskId;w.status='running';
    return {taskId:t.taskId,workerId:w.workerId,leaseToken:token,leaseUntil:t.leaseUntil};
  }
  function beginInference(input) {
    const w=workers.get(text(input?.workerId,'workerId',128)), t=tasks.get(text(input?.taskId,'taskId',128));
    if(!w||!t||t.status!=='leased'||t.assignedWorkerId!==w.workerId) throw fail('inference_without_lease','inference requires task lease');
    if(w.kind!=='dots') throw fail('service_worker_cannot_infer','service worker is not a model brain');
    if(!w.heartbeatAt||now()-Date.parse(w.heartbeatAt)>heartbeatTtlMs||!t.leaseUntil||now()>Date.parse(t.leaseUntil)) throw fail('lease_expired','fresh heartbeat and unexpired task lease required');
    if(activeInference>=maxConcurrentInference) throw fail('inference_capacity','concurrent inference ceiling reached');
    const slotId=text(input.slotId,'slotId',128);
    if(inferenceSlots.has(slotId)) throw fail('duplicate_inference_slot','inference slot already exists');
    inferenceSlots.set(slotId,{workerId:w.workerId,taskId:t.taskId,brain:w.brain});
    activeInference++;
    return {slotId,activeInference,maxConcurrentInference};
  }
  function abortInference(input) {
    const slotId=text(input?.slotId,'slotId',128), slot=inferenceSlots.get(slotId);
    if(!slot) throw fail('inference_slot_not_found','active inference slot not found');
    if(slot.workerId!==input.workerId||slot.taskId!==input.taskId) throw fail('inference_slot_mismatch','inference slot owner mismatch');
    inferenceSlots.delete(slotId);activeInference--;
    return {slotId,released:true,activeInference};
  }
  function recordInference(input) {
    const eventId=text(input?.eventId,'eventId',128); if(inferenceEvents.has(eventId)) throw fail('duplicate_inference_event','event already counted');
    const slotId=text(input.slotId,'slotId',128), slot=inferenceSlots.get(slotId);
    if(!slot) throw fail('missing_inference_slot','completed inference requires a prior active inference slot');
    const w=workers.get(text(input.workerId,'workerId',128)), t=tasks.get(text(input.taskId,'taskId',128));
    if(slot.workerId!==input.workerId||slot.taskId!==input.taskId) throw fail('inference_slot_mismatch','inference slot owner mismatch');
    if(!w||!t||t.status!=='leased'||t.assignedWorkerId!==w.workerId) throw fail('inference_without_lease','inference requires task lease');
    if(w.kind!=='dots') throw fail('service_worker_cannot_infer','service worker is not a model brain');
    const brain=text(input.brain,'brain',100), model=text(input.model,'model',120), provider=text(input.provider,'provider',80);
    const outputSha256=text(input.outputSha256,'outputSha256',64);
    if(brain!==w.brain) throw fail('brain_attribution_mismatch','brain does not match registered worker');
    if(input.status!=='completed') throw fail('inference_not_completed','only completed inference is countable');
    integer(input.inputTokens,'inputTokens',0,100000000);integer(input.outputTokens,'outputTokens',0,100000000);
    if(!/^[a-f0-9]{64}$/.test(outputSha256)) throw fail('invalid_output_hash','output hash invalid');
    const event={eventId,workerId:w.workerId,taskId:t.taskId,brain,model,provider,status:'completed',calls:1,inputTokens:input.inputTokens,outputTokens:input.outputTokens,outputSha256,completedAt:new Date(now()).toISOString()};
    inferenceEvents.set(eventId,event);t.inferenceEventId=eventId;w.lastInferenceAt=event.completedAt;inferenceSlots.delete(slotId);activeInference--;return {...event};
  }
  function completeTask(input) {
    const t=tasks.get(text(input?.taskId,'taskId',128)), w=workers.get(text(input?.workerId,'workerId',128));
    if(!t) throw fail('task_not_found','task not registered');
    if(!w||t.assignedWorkerId!==w.workerId||t.status!=='leased') throw fail('lease_mismatch','lease owner mismatch');
    if(typeof input.leaseToken!=='string'||digest(input.leaseToken)!==t.leaseTokenHash) throw fail('invalid_lease_token','lease token invalid');
    if(!t.leaseUntil||now()>Date.parse(t.leaseUntil)||!w.heartbeatAt||now()-Date.parse(w.heartbeatAt)>heartbeatTtlMs) throw fail('lease_expired','completion requires a fresh heartbeat and unexpired lease');
    if(w.kind==='dots'&&!t.inferenceEventId) throw fail('missing_inference_evidence','Dots completion requires named completed inference');
    if(w.kind==='service'&&t.inferenceEventId) throw fail('service_inference_forbidden','service task cannot carry inference');
    t.status='completed';t.completedAt=new Date(now()).toISOString();t.receiptId=input.receiptId?text(input.receiptId,'receiptId',128):null;
    w.currentTaskId=null;w.status='idle';delete t.leaseTokenHash;delete t.leaseUntil;
    return {taskId:t.taskId,status:t.status,receiptId:t.receiptId,inferenceEventId:t.inferenceEventId};
  }
  function expireStale() {
    let staleWorkers=0,expiredTasks=0;
    const requeue=(t)=>{t.status='queued';t.assignedWorkerId=null;delete t.leaseTokenHash;delete t.leaseUntil;t.inferenceEventId=null;for(const [slotId,slot] of inferenceSlots){if(slot.taskId===t.taskId){inferenceSlots.delete(slotId);activeInference--;}}expiredTasks++;};
    for(const t of tasks.values()){
      if(t.status==='leased'&&t.leaseUntil&&now()>Date.parse(t.leaseUntil)){
        const owner=workers.get(t.assignedWorkerId);requeue(t);
        if(owner&&owner.currentTaskId===t.taskId){owner.currentTaskId=null;const fresh=owner.heartbeatAt&&now()-Date.parse(owner.heartbeatAt)<=heartbeatTtlMs;owner.status=fresh?'idle':'stale';}
      }
    }
    for(const w of workers.values()){
      const fresh=w.heartbeatAt&&now()-Date.parse(w.heartbeatAt)<=heartbeatTtlMs;
      if(!fresh&&!['disabled','blocked'].includes(w.status)){if(w.status!=='stale')staleWorkers++;w.status='stale';if(w.currentTaskId){const t=tasks.get(w.currentTaskId);if(t&&t.status==='leased')requeue(t);w.currentTaskId=null;}}
    }
    return {staleWorkers,expiredTasks};
  }
  function snapshot() {
    const workerCounts=Object.fromEntries(WORKER_STATES.map(s=>[s,0])),workerKinds={dots:0,service:0},taskCounts=Object.fromEntries(TASK_STATES.map(s=>[s,0])),inferenceByBrain={};
    for(const w of workers.values()){workerCounts[w.status]++;workerKinds[w.kind]++;}
    for(const t of tasks.values())taskCounts[t.status]++;
    for(const e of inferenceEvents.values()){const k=e.brain+'/'+e.provider+'/'+e.model;inferenceByBrain[k]=(inferenceByBrain[k]||0)+1;}
    return {logicalWorkersRegistered:workers.size,logicalWorkerLimit:maxLogicalWorkers,shardCount,workerCounts,workerKinds,taskCounts,
      inferenceCalls:inferenceEvents.size,inferenceByBrain,activeInferenceConcurrencyLimit:maxConcurrentInference,activeInference,
      semantics:{registeredIsNotRunning:true,heartbeatIsNotInference:true,serviceWorkersAreNotInference:true}};
  }
  return Object.freeze({register,heartbeat,createTask,claimTask,beginInference,abortInference,recordInference,completeTask,expireStale,snapshot});
}
module.exports={createLogicalSwarm,stableShard,WORKER_KINDS,WORKER_STATES,TASK_STATES};
