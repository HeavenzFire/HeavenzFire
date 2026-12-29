'use strict';
class SelfHealingMonitor{
 constructor({leases,missedLimit=3,leaseMs=30000,onReassign=()=>{}}={}){if(!leases||typeof leases.revoke!=='function'||typeof leases.claim!=='function')throw new TypeError('FENCED_LEASE_COORDINATOR_REQUIRED');this.leases=leases;this.missedLimit=missedLimit;this.leaseMs=leaseMs;this.onReassign=onReassign;this.missed=new Map();}
 heartbeat(dotId,worker,fence){this.missed.set(dotId,0);return this.leases.heartbeat(dotId,worker,fence,this.leaseMs);}
 missedHeartbeat(dotId,{worker,fence,replacementWorker,now=Date.now()}={}){const n=(this.missed.get(dotId)||0)+1;this.missed.set(dotId,n);if(n<this.missedLimit)return{reassigned:false,missed:n};const start=process.hrtime.bigint(),revoked=this.leases.revoke(dotId,fence,now),lease=this.leases.claim(dotId,replacementWorker,this.leaseMs,now);this.missed.set(dotId,0);this.onReassign({dotId,from:worker,to:replacementWorker,fence:lease.fence});const recoveryMs=Number(process.hrtime.bigint()-start)/1e6;return{reassigned:true,missed:n,revoked,lease,recoveryMs,withinGate:recoveryMs<2000};}
}
module.exports={SelfHealingMonitor};
