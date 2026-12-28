'use strict';
const crypto = require('node:crypto');
const { ROLES } = require('../QuantumLab/sixteen-role-orchestrator.cjs');

const ROLE_IDS = Object.freeze(ROLES.map(role => role.id));

class WorkerFleet {
  constructor({onlineCap=10000,localCap=8,localActiveCap=4,leaseMs=30000,queueCap=2000,clock=()=>Date.now()}={}) {
    this.onlineCap=onlineCap;this.localCap=localCap;this.localActiveCap=localActiveCap;this.leaseMs=leaseMs;this.queueCap=queueCap;this.clock=clock;
    this.online=new Map();this.shards=Array.from({length:64},()=>new Map());this.local=new Map();this.queue=[];this.counts={onlineRegistered:0,onlineFailed:0,localRejectedByCap:0,routed:0,completed:0,rejectedByBackpressure:0};
  }
  shard(id){return crypto.createHash('sha256').update(id).digest().readUInt32BE(0)%64;}
  role(id){return ROLE_IDS[crypto.createHash('sha256').update(id).digest().readUInt32BE(4)%ROLE_IDS.length];}
  registerOnline(id,capabilities=[]){
    if(typeof id!=='string'||!/^[\w.:-]{1,96}$/.test(id)||!Array.isArray(capabilities))return{ok:false,code:'INVALID_WORKER_ID'};
    const old=this.online.get(id),now=this.clock();
    if(old){old.state='idle';old.active=0;old.activeTaskId=null;old.lastHeartbeat=now;old.leaseUntil=now+this.leaseMs;old.capabilities=capabilities.slice(0,32);return{ok:true,reconnected:true,shard:old.shard,roleId:old.roleId};}
    if(this.online.size>=this.onlineCap)return{ok:false,code:'ONLINE_REGISTRY_FULL'};
    const worker={id,shard:this.shard(id),roleId:this.role(id),state:'idle',lastHeartbeat:now,leaseUntil:now+this.leaseMs,capabilities:capabilities.slice(0,32),active:0,activeTaskId:null,failures:0};
    this.online.set(id,worker);this.shards[worker.shard].set(id,worker);
    this.counts.onlineRegistered++;return{ok:true,reconnected:false,shard:worker.shard,roleId:worker.roleId};
  }
  heartbeatOnline(id){const w=this.online.get(id);if(!w)return{ok:false,code:'UNKNOWN_WORKER'};w.lastHeartbeat=this.clock();w.leaseUntil=w.lastHeartbeat+this.leaseMs;if(w.state==='failed'){w.state='idle';w.active=0;w.activeTaskId=null;}return{ok:true,leaseUntil:w.leaseUntil};}
  registerLocal(id){if(typeof id!=='string'||!/^[\w.:-]{1,96}$/.test(id))return{ok:false,code:'INVALID_WORKER_ID'};if(this.local.has(id))return{ok:true,reconnected:true};if(this.local.size>=this.localCap){this.counts.localRejectedByCap++;return{ok:false,code:'LOCAL_WORKER_CAP_REACHED',cap:this.localCap};}this.local.set(id,{id,state:'idle',active:0});return{ok:true,reconnected:false};}
  startLocal(id){const w=this.local.get(id);if(!w)return{ok:false,code:'UNKNOWN_LOCAL_WORKER'};const active=[...this.local.values()].filter(x=>x.active>0).length;if(active>=this.localActiveCap)return{ok:false,code:'LOCAL_ACTIVE_CAP_REACHED',cap:this.localActiveCap};w.active=1;w.state='active';return{ok:true};}
  stopLocal(id){const w=this.local.get(id);if(!w)return{ok:false,code:'UNKNOWN_LOCAL_WORKER'};w.active=0;w.state='idle';return{ok:true};}
  route(task){
    if(!task||typeof task.id!=='string'||task.id.length>128||!Array.isArray(task.capabilities||[]))return{ok:false,code:'INVALID_TASK'};
    const queued=this.queue.length>0;
    if(!queued&&this.queue.length>=this.queueCap){this.counts.rejectedByBackpressure++;return{ok:false,code:'ONLINE_BACKPRESSURE_FULL'};}
    const candidateTask=queued?this.queue[0]:task,now=this.clock();
    const eligible=[...this.online.values()].filter(w=>w.leaseUntil>now&&w.state!=='failed'&&w.active===0&&(!candidateTask.roleId||candidateTask.roleId===w.roleId)&&(!candidateTask.workerId||candidateTask.workerId===w.id)&&(candidateTask.capabilities||[]).every(c=>w.capabilities.includes(c)));
    eligible.sort((a,b)=>a.shard-b.shard||a.id.localeCompare(b.id));
    if(!eligible.length){if(this.queue.length>=this.queueCap){this.counts.rejectedByBackpressure++;return{ok:false,code:'ONLINE_BACKPRESSURE_FULL'};}this.queue.push({...task,queuedAt:now});return{ok:true,queued:true,depth:this.queue.length};}
    const w=eligible[0];if(queued)this.queue.shift();w.active=1;w.state='active';w.activeTaskId=candidateTask.id;this.counts.routed++;return{ok:true,workerId:w.id,shard:w.shard,roleId:w.roleId,taskId:candidateTask.id,fromQueue:queued};
  }
  claim(workerId,task){
    const worker=this.online.get(workerId),now=this.clock();
    if(!worker)return{ok:false,code:'UNKNOWN_WORKER'};
    if(worker.leaseUntil<=now||worker.state==='failed')return{ok:false,code:'WORKER_LEASE_EXPIRED'};
    if(worker.active)return{ok:false,code:'WORKER_ALREADY_ACTIVE'};
    if(!task||typeof task.id!=='string'||worker.roleId!==task.roleId)return{ok:false,code:'ROLE_NOT_ELIGIBLE'};
    worker.active=1;worker.state='active';worker.activeTaskId=task.id;this.counts.routed++;
    return{ok:true,workerId,shard:worker.shard,roleId:worker.roleId,taskId:task.id};
  }
  complete(id,{failed=false}={}){const w=this.online.get(id);if(!w)return{ok:false,code:'UNKNOWN_WORKER'};w.active=0;w.activeTaskId=null;if(failed){w.state='failed';w.failures++;this.counts.onlineFailed++;}else w.state='idle';this.counts.completed++;return{ok:true};}
  sweep(){const now=this.clock();let expired=0;for(const w of this.online.values())if(w.leaseUntil<=now&&w.state!=='failed'){w.state='failed';w.active=0;w.activeTaskId=null;w.failures++;this.counts.onlineFailed++;expired++;}return{expired};}
  metrics(){let active=0,idle=0,failed=0;for(const w of this.online.values()){if(w.state==='active')active++;else if(w.state==='failed')failed++;else idle++;}return{onlineRegistered:this.online.size,onlineActive:active,onlineIdle:idle,onlineFailed:failed,shardCount:this.shards.length,nonEmptyShards:this.shards.filter(shard=>shard.size>0).length,roleCounts:Object.fromEntries(ROLE_IDS.map(roleId=>[roleId,[...this.online.values()].filter(worker=>worker.roleId===roleId).length])),localRegistered:this.local.size,localActive:[...this.local.values()].filter(w=>w.active).length,localCap:this.localCap,localRejectedByCap:this.counts.localRejectedByCap,onlineQueued:this.queue.length,...this.counts};}
}
module.exports={ROLE_IDS,WorkerFleet};
