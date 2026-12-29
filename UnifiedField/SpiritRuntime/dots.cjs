'use strict';
const crypto=require('node:crypto');
const {validateDot,STATES}=require('./schemas.cjs');
const {canonicalJson,sha256}=require('../NativeCore/canonical.cjs');
const NEXT={PENDING:['LEASED'],LEASED:['RUNNING','PENDING','FAILED'],RUNNING:['COMMITTED','FAILED','PENDING'],COMMITTED:[],FAILED:[]};
function makeDot({id,serviceId,payload,leaseExpiresUtc=new Date(0).toISOString()}){
 const dot={id,serviceId,payloadHash:sha256(payload),state:'PENDING',leaseExpiresUtc,attemptCount:0,receiptHash:null};
 validateDot(dot); return Object.freeze(dot);
}
function transitionDot(dot,to,{leaseOwner,leaseExpiresUtc,receipt}={}){
 validateDot(dot); if(!NEXT[dot.state].includes(to))throw new Error('INVALID_DOT_TRANSITION:'+dot.state+'->'+to);
 const next={...dot,state:to};
 if(to==='LEASED'){if(!leaseOwner||!leaseExpiresUtc||!Number.isFinite(Date.parse(leaseExpiresUtc)))throw new TypeError('lease owner and valid expiry required');next.leaseOwner=leaseOwner;next.leaseExpiresUtc=leaseExpiresUtc;next.attemptCount++;}
 if(to==='RUNNING'&&!next.leaseOwner)throw new Error('LEASE_REQUIRED');
 if(to==='PENDING'){delete next.leaseOwner;next.leaseExpiresUtc=new Date(0).toISOString();}
 if(to==='COMMITTED'||to==='FAILED'){if(!receipt)throw new TypeError('terminal transition requires receipt');next.receiptHash=sha256(receipt);delete next.leaseOwner;}
 validateDot(next); return Object.freeze(next);
}
class DotQueue{
 constructor(){this.items=new Map();}
 enqueue(dot){validateDot(dot);if(this.items.has(dot.id))return false;this.items.set(dot.id,dot);return true;}
 get(id){return this.items.get(id);}
 claim(id,worker,leaseMs=30000,now=Date.now()){const d=this.get(id);if(!d)throw new Error('DOT_NOT_FOUND');if(d.state!=='PENDING'&&!(d.state==='LEASED'&&Date.parse(d.leaseExpiresUtc)<=now))throw new Error('DOT_NOT_CLAIMABLE');const leased=transitionDot(d,'LEASED',{leaseOwner:worker,leaseExpiresUtc:new Date(now+leaseMs).toISOString()});this.items.set(id,leased);return leased;}
 run(id){const d=this.get(id);const running=transitionDot(d,'RUNNING');this.items.set(id,running);return running;}
 finish(id,receipt,ok=true){const d=this.get(id);const done=transitionDot(d,ok?'COMMITTED':'FAILED',{receipt});this.items.set(id,done);return done;}
}
module.exports={makeDot,transitionDot,DotQueue};
