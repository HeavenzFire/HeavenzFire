'use strict';
const {sha256}=require('../NativeCore/canonical.cjs');
class DotLeaseCoordinator{
 constructor({store,namespace='swarm:lease'}={}){if(!store||typeof store.update!=='function')throw new TypeError('DURABLE_STORE_REQUIRED');this.store=store;this.namespace=namespace;}
 key(id){if(typeof id!=='string'||!id)throw new TypeError('DOT_ID_REQUIRED');return this.namespace+':'+id;}
 claim(id,worker,leaseMs=30000,now=Date.now()){if(typeof worker!=='string'||!worker||!Number.isSafeInteger(leaseMs)||leaseMs<1)throw new TypeError('LEASE_INPUT_INVALID');let claimed;this.store.insertIfAbsent(this.key(id),{dotId:id,state:'PENDING',fence:0,attempt:0,leaseUntilMs:0,receiptHash:null});this.store.update(this.key(id),current=>{if(current&&current.state==='COMMITTED')throw new Error('DOT_ALREADY_COMMITTED');if(current&&current.leaseUntilMs>now)throw new Error('LEASE_HELD');claimed={dotId:id,worker,fence:(current?.fence||0)+1,leaseUntilMs:now+leaseMs,state:'LEASED',attempt:(current?.attempt||0)+1,receiptHash:null};return claimed;});return claimed;}
 heartbeat(id,worker,fence,leaseMs=30000,now=Date.now()){let next;this.store.update(this.key(id),current=>{if(!current||current.state!=='LEASED'||current.worker!==worker||current.fence!==fence||current.leaseUntilMs<=now)throw new Error('LEASE_FENCE_REJECTED');next={...current,leaseUntilMs:now+leaseMs};return next;});return next;}
 commit(id,worker,fence,receipt,now=Date.now()){if(receipt===undefined||receipt===null)throw new TypeError('COMMIT_RECEIPT_REQUIRED');const receiptHash=sha256(receipt);let result;this.store.update(this.key(id),current=>{if(current&&current.state==='COMMITTED'){if(current.receiptHash===receiptHash){result={...current,idempotent:true};return current;}throw new Error('COMMIT_ALREADY_FINALIZED');}if(!current||current.state!=='LEASED'||current.worker!==worker||current.fence!==fence||current.leaseUntilMs<=now)throw new Error('LEASE_FENCE_REJECTED');result={...current,state:'COMMITTED',receiptHash,committedAtMs:now};return result;});return result;}
 snapshot(id){return this.store.get(this.key(id))||null;}
}
module.exports={DotLeaseCoordinator};
