'use strict';
const crypto = require('node:crypto');
const DEFAULT_POLICY = Object.freeze({ denyRisk: 0.85, denyTrust: 0.15, minEvidence: 0.6 });
const CODE_VERSION = 'hive-dag-v1';
function decide(t, p = DEFAULT_POLICY) {
  if (![t.risk,t.trust,t.evidence].every(Number.isFinite)) return -1;
  if (t.risk >= p.denyRisk || t.trust <= p.denyTrust) return -1;
  if (t.evidence < p.minEvidence) return 0;
  return 1;
}
function hashHex(v) { return crypto.createHash('sha256').update(v).digest('hex'); }
function digestWork(seed, rounds) {
  let v = Buffer.from(seed);
  for (let i=0;i<rounds;i++) v=crypto.createHash('sha256').update(v).digest();
  return v.toString('hex');
}
function stableKey(t, policyVersion, tenantId) {
  return [tenantId,policyVersion,CODE_VERSION,t.op,hashHex(t.canonicalInput)].join(':');
}
class BloomFilter {
  constructor(n=1024, fp=0.001) {
    if (!Number.isInteger(n)||n<1||!(fp>0&&fp<1)) throw new RangeError('invalid Bloom parameters');
    this.bitCount=Math.max(64,Math.ceil(-n*Math.log(fp)/(Math.log(2)**2)));
    this.hashCount=Math.max(1,Math.round(this.bitCount/n*Math.log(2)));
    this.words=new Uint32Array(Math.ceil(this.bitCount/32));
  }
  indexes(v) {
    const d=crypto.createHash('sha256').update(String(v)).digest();
    const a=d.readUInt32LE(0), b=d.readUInt32LE(4)|1, out=[];
    for(let i=0;i<this.hashCount;i++) out.push((a+Math.imul(i,b)+Math.imul(i,i))>>>0 % this.bitCount);
    return out.map(x=>x%this.bitCount);
  }
  add(v) { for(const bit of this.indexes(v)) this.words[bit>>>5]|=(1<<(bit&31)); }
  mightContain(v) { return this.indexes(v).every(bit=>(this.words[bit>>>5]&(1<<(bit&31)))!==0); }
}
function allocateShared(T,n) {
  const B=typeof SharedArrayBuffer==='function'?SharedArrayBuffer:ArrayBuffer;
  return new T(new B(T.BYTES_PER_ELEMENT*n));
}
class TaskSoA {
  constructor(n) {
    if(!Number.isInteger(n)||n<1) throw new RangeError('capacity must be positive');
    this.capacity=n; this.stateLane=allocateShared(Int8Array,n);
    this.workerLane=allocateShared(Int32Array,n);
    this.evidenceHashLane=allocateShared(BigUint64Array,n);
    this.leaseExpiryLane=allocateShared(BigInt64Array,n);
    this.localityCoordLane=allocateShared(Float64Array,n*2);
  }
  write(i,t,state) {
    this.stateLane[i]=state; this.workerLane[i]=-1;
    this.evidenceHashLane[i]=BigInt('0x'+hashHex(String(t.evidence)).slice(0,16));
    this.leaseExpiryLane[i]=BigInt(t.leaseExpiry||0);
    this.localityCoordLane[i*2]=t.x||0; this.localityCoordLane[i*2+1]=t.y||0;
  }
}
function executeBaseline(tasks,o={}) {
  const p=o.policy||DEFAULT_POLICY, pv=o.policyVersion||'policy-v1', tenant=o.tenantId||'benchmark-tenant';
  const rounds=o.rounds??32, revoked=o.revoked||new Set(), outputs=new Array(tasks.length);
  let denied=0,abstained=0,executed=0;
  for(let i=0;i<tasks.length;i++) {
    const t=tasks[i], state=decide(t,p);
    if(state!==1||revoked.has(t.signature)) {
      const s=state===1?-1:state; outputs[i]={state:s,result:null};
      if(s===-1)denied++;else abstained++; continue;
    }
    const k=stableKey(t,pv,tenant), a=digestWork(k+':normalize',rounds), b=digestWork(a+':execute',rounds);
    outputs[i]={state:1,result:b}; executed++;
  }
  return {outputs,denied,abstained,executed,cacheHits:0};
}
function executeOptimized(tasks,o={}) {
  const p=o.policy||DEFAULT_POLICY,pv=o.policyVersion||'policy-v1',tenant=o.tenantId||'benchmark-tenant';
  const rounds=o.rounds??32,revoked=o.revoked||new Set();
  const bloom=new BloomFilter(Math.max(64,revoked.size*2+1),0.001);
  for(const s of revoked)bloom.add(s);
  const soa=new TaskSoA(tasks.length),cache=new Map(),outputs=new Array(tasks.length);
  let denied=0,abstained=0,executed=0,cacheHits=0;
  for(let i=0;i<tasks.length;i++) {
    const t=tasks[i],state=decide(t,p);
    const revokedCandidate=bloom.mightContain(t.signature);
    const isRevoked=revokedCandidate&&revoked.has(t.signature);
    const finalState=isRevoked&&state===1?-1:state;
    soa.write(i,t,finalState);
    if(finalState!==1) {
      outputs[i]={state:finalState,result:null};
      if(finalState===-1)denied++;else abstained++;continue;
    }
    const k=stableKey(t,pv,tenant);let result=cache.get(k);
    if(result===undefined) {
      const a=digestWork(k+':normalize',rounds);result=digestWork(a+':execute',rounds);
      cache.set(k,result);executed++;
    } else cacheHits++;
    outputs[i]={state:1,result};
  }
  return {outputs,denied,abstained,executed,cacheHits,soa};
}
function makeWorkload(count=100000,uniqueDagCount=50) {
  if(!Number.isInteger(count)||count<1||!Number.isInteger(uniqueDagCount)||uniqueDagCount<1)throw new RangeError('invalid workload size');
  const tasks=new Array(count);
  for(let i=0;i<count;i++) {
    const burst=Math.floor(i/2500)%4,key=(i+burst*7)%uniqueDagCount;
    const riskDenied=i%20===0,revokedTask=i%20===10,abstain=!riskDenied&&!revokedTask&&i%10===1;
    tasks[i]={id:'task-'+i,op:'transform',canonicalInput:'shared-subdag-'+key,
      risk:riskDenied?0.95:0.2,trust:0.95,evidence:abstain?0.2:0.98,
      signature:(riskDenied||revokedTask)?'revoked-signature-'+(i%97):'valid-signature',
      leaseExpiry:2000000000+i,x:burst*10+(key%10),y:key%7};
  }
  return tasks;
}
function compareOutputs(a,b) {
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i].state!==b[i].state||a[i].result!==b[i].result)return false;
  return true;
}
module.exports={DEFAULT_POLICY,decide,BloomFilter,TaskSoA,makeWorkload,executeBaseline,executeOptimized,compareOutputs};
