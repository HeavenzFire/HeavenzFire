'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {decide,BloomFilter,TaskSoA,makeWorkload,makeCacheKey,executeBaseline,executeOptimized,compareOutputs}=require('./zero-copy-engine.cjs');
test('ternary admission thresholds and malformed evidence fail closed',()=>{
 assert.equal(decide({risk:.9,trust:.9,evidence:1}),-1);
 assert.equal(decide({risk:.2,trust:.9,evidence:.2}),0);
 assert.equal(decide({risk:.2,trust:.9,evidence:.9}),1);
 assert.equal(decide({risk:NaN,trust:.9,evidence:.9}),-1);
});
test('Bloom positive is only a candidate and exact membership decides',()=>{
 const b=new BloomFilter(8,.01);b.add('revoked');assert.equal(b.mightContain('revoked'),true);
 const exact=new Set(['revoked']);const candidate='not-revoked';
 assert.equal(b.mightContain(candidate)&&exact.has(candidate),false);
});
test('SoA lanes preserve required typed representations',()=>{
 const s=new TaskSoA(2);s.write(0,{evidence:.9,leaseExpiry:123,x:1,y:2},-1);s.write(1,{evidence:.9,leaseExpiry:456,x:3,y:4},1);
 assert.ok(s.stateLane instanceof Int8Array);assert.ok(s.workerLane instanceof Int32Array);
 assert.ok(s.evidenceHashLane instanceof BigUint64Array);assert.ok(s.leaseExpiryLane instanceof BigInt64Array);
 assert.ok(s.localityCoordLane instanceof Float64Array);assert.equal(s.stateLane[0],-1);assert.equal(s.stateLane[1],1);
});
test('optimized results equal baseline and repeated DAGs are reused',()=>{
 const tasks=makeWorkload(2000,10),revoked=new Set(Array.from({length:97},(_,i)=>'revoked-signature-'+i)),opts={revoked,rounds:2};
 const a=executeBaseline(tasks,opts),b=executeOptimized(tasks,opts);
 assert.equal(compareOutputs(a.outputs,b.outputs),true);assert.equal(a.denied,b.denied);assert.equal(a.abstained,b.abstained);
 assert.ok(b.cacheHits>0);assert.ok(b.executedNodes<a.executedNodes);assert.ok(b.normalizedCacheHits>b.terminalCacheHits);assert.equal(b.soa.stateLane.length,tasks.length);
 const revokedValid=tasks.find(x=>x.signature.startsWith('revoked-')&&x.risk<0.85);
 assert.ok(revokedValid);assert.equal(b.outputs[Number(revokedValid.id.slice(5))].state,-1);
});
test('cache key binds tenant, policy, code, operation node, and input digest',()=>{
 const base=makeCacheKey('tenant-a','policy-v1','op:normalize','digest-a');
 assert.notEqual(base,makeCacheKey('tenant-b','policy-v1','op:normalize','digest-a'));
 assert.notEqual(base,makeCacheKey('tenant-a','policy-v2','op:normalize','digest-a'));
 assert.notEqual(base,makeCacheKey('tenant-a','policy-v1','other-op:normalize','digest-a'));
 assert.notEqual(base,makeCacheKey('tenant-a','policy-v1','op:normalize','digest-b'));
});
test('admission gate is reapplied before any cache reuse',()=>{
 const tasks=makeWorkload(100,2),a=executeOptimized(tasks,{rounds:1});
 const b=executeOptimized(tasks,{rounds:1,policy:{denyRisk:.1,denyTrust:.15,minEvidence:.6}});
 assert.ok(a.outputs.some(x=>x.state===1));assert.ok(b.outputs.every(x=>x.state!==1));
});
