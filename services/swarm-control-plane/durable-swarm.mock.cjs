'use strict';
const crypto=require('node:crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function createDurableSwarmMock({now=Date.now,heartbeatTtlMs=90000}={}){
 const workers=new Map(),tasks=new Map(),leases=new Map(),heartbeats=new Map(),inference=new Map(),receipts=new Map();let inferenceSlot=null;
 function register(w){if(!w||!w.worker_id||!['dots','service'].includes(w.worker_kind)||!w.role)throw Error('INVALID_WORKER');
  const old=workers.get(w.worker_id);if(old&&(old.worker_kind!==w.worker_kind||old.role!==w.role||old.brain!==(w.brain||null)))throw Error('WORKER_IDENTITY_CONFLICT');
  if(!old)workers.set(w.worker_id,{...w,brain:w.brain||null,capabilities:[...(w.capabilities||[])],status:'registered',last_heartbeat_at:null});
  return {...workers.get(w.worker_id)};
 }
 function heartbeat(id,observedAt=now()){const w=workers.get(id);if(!w)throw Error('WORKER_NOT_FOUND');
  if(observedAt>now()+300000||observedAt<now()-3600000)throw Error('HEARTBEAT_CLOCK_SKEW');
  w.last_heartbeat_at=observedAt;w.status=w.status==='blocked'||w.status==='disabled'?w.status:'idle';
  const h=heartbeats.get(id)||{sequence:0};h.sequence++;h.observed_at=observedAt;heartbeats.set(id,h);return {...h};}
 function createTask(t){if(tasks.has(t.idempotency_key)){const old=tasks.get(t.idempotency_key);if(old.payload_sha256!==t.payload_sha256)throw Error('IDEMPOTENCY_CONFLICT');return {...old};}
  if(!/^[a-f0-9]{64}$/.test(t.payload_sha256)||!['dots','service'].includes(t.target_kind))throw Error('INVALID_TASK');
  const row={...t,task_id:t.task_id||crypto.randomUUID(),status:'queued',lease_epoch:0,assigned_worker_id:null};tasks.set(row.idempotency_key,row);return {...row};}
 function claim(id,leaseMs=90000){const w=workers.get(id);if(!w||!w.last_heartbeat_at||now()-w.last_heartbeat_at>heartbeatTtlMs||['blocked','disabled'].includes(w.status))throw Error('WORKER_NOT_LIVE');
  for(const l of leases.values())if(l.worker_id===id&&!l.released_at&&l.lease_until>now())return null;
  const t=[...tasks.values()].filter(x=>x.status==='queued'&&x.target_kind===w.worker_kind&&(x.required_capabilities||[]).every(c=>w.capabilities.includes(c))).sort((a,b)=>a.created_at-b.created_at)[0];
  if(!t)return null;t.status='leased';t.assigned_worker_id=id;t.lease_epoch++;
  const l={task_id:t.task_id,worker_id:id,fencing_token:t.lease_epoch,lease_until:now()+leaseMs,released_at:null};leases.set(t.task_id,l);w.status='running';return {...l};}
 function fence(taskId,workerId,token){const t=[...tasks.values()].find(x=>x.task_id===taskId),l=leases.get(taskId);
  if(!t||t.status!=='leased'||t.assigned_worker_id!==workerId||!l||l.released_at||l.lease_until<=now()||l.worker_id!==workerId||l.fencing_token!==token)throw Error('FENCE_REJECTED');return {t,l,w:workers.get(workerId)};}
 function beginInference(e){const {w}=fence(e.task_id,e.worker_id,e.fencing_token);if(w.worker_kind!=='dots')throw Error('INFERENCE_BRAIN_REJECTED');if(inferenceSlot&&inferenceSlot.lease_until>now())return {admitted:false,concurrency_limit:1};inferenceSlot={worker_id:e.worker_id,task_id:e.task_id,fencing_token:e.fencing_token,lease_until:leases.get(e.task_id).lease_until};return {admitted:true,concurrency_limit:1};}\n function abortInference(e){if(!inferenceSlot||inferenceSlot.worker_id!==e.worker_id||inferenceSlot.task_id!==e.task_id||inferenceSlot.fencing_token!==e.fencing_token)throw Error('INFERENCE_SLOT_MISMATCH');inferenceSlot=null;return {released:true};}\n function recordInference(e){const {t,l,w}=fence(e.task_id,e.worker_id,e.fencing_token);if(!inferenceSlot||inferenceSlot.worker_id!==e.worker_id||inferenceSlot.task_id!==e.task_id||inferenceSlot.fencing_token!==e.fencing_token)throw Error('INFERENCE_SLOT_REQUIRED');
  if(w.worker_kind!=='dots'||w.brain!==e.brain)throw Error('INFERENCE_BRAIN_REJECTED');
  if(inference.has(e.event_id))throw Error('DUPLICATE_INFERENCE_EVENT');
  if(!/^[a-f0-9]{64}$/.test(e.output_sha256)||!Number.isSafeInteger(e.input_tokens)||!Number.isSafeInteger(e.output_tokens))throw Error('INVALID_INFERENCE');
  inference.set(e.event_id,{...e,calls:1});inferenceSlot=null;return {...inference.get(e.event_id)};}
 function complete(taskId,workerId,token,receiptHash=null){const {t,l,w}=fence(taskId,workerId,token);
  if(w.worker_kind==='dots'&&![...inference.values()].some(e=>e.task_id===taskId&&e.worker_id===workerId&&e.fencing_token===token))throw Error('NAMED_INFERENCE_REQUIRED');
  t.status='completed';l.released_at=now();w.status='idle';if(receiptHash)link({task_id:taskId,worker_id:workerId,fencing_token:token,receipt_hash:receiptHash});return {task_id:taskId,status:t.status};}
 function link(x){fence(x.task_id,x.worker_id,x.fencing_token);if(!/^[a-f0-9]{64}$/.test(x.receipt_hash))throw Error('INVALID_RECEIPT_HASH');receipts.set(x.receipt_hash,{...x});return {linked:true,receipt_hash:x.receipt_hash};}
 function reclaim(){let reclaimed=0,stale=0;if(inferenceSlot&&inferenceSlot.lease_until<=now())inferenceSlot=null;for(const l of leases.values())if(!l.released_at&&l.lease_until<=now()){l.released_at=now();const t=[...tasks.values()].find(x=>x.task_id===l.task_id);if(t&&t.status==='leased'&&t.lease_epoch===l.fencing_token){t.status='queued';t.assigned_worker_id=null;reclaimed++;}const w=workers.get(l.worker_id);if(w&&w.status==='running')w.status=w.last_heartbeat_at&&now()-w.last_heartbeat_at<=heartbeatTtlMs?'idle':'stale';}
  for(const w of workers.values())if(!['blocked','disabled','stale'].includes(w.status)&&(!w.last_heartbeat_at||now()-w.last_heartbeat_at>heartbeatTtlMs)){w.status='stale';stale++;}
  return {reclaimed_tasks:reclaimed,stale_workers:stale};}
 return Object.freeze({register,heartbeat,createTask,claim,beginInference,abortInference,recordInference,complete,link,reclaim,snapshot:()=>({workers:workers.size,tasks:tasks.size,leases:leases.size,heartbeats:heartbeats.size,inferenceCalls:inference.size,receiptLinks:receipts.size})});
}
module.exports={createDurableSwarmMock,hash};
