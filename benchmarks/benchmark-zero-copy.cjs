'use strict';
const os=require('node:os');const {performance}=require('node:perf_hooks');
const {makeWorkload,decide,executeBaseline,executeOptimized,compareOutputs}=require('./zero-copy-engine.cjs');
function pct(a,p){const s=[...a].sort((x,y)=>x-y);return s[Math.max(0,Math.ceil(s.length*p)-1)];}
function measure(fn){const cpu=process.cpuUsage(),mem=process.memoryUsage().rss,t=performance.now(),result=fn(),wall=performance.now()-t,c=process.cpuUsage(cpu);
 return {result,wallMs:wall,cpuMs:(c.user+c.system)/1000,rssDeltaBytes:process.memoryUsage().rss-mem};}
function countSafetyViolations(tasks,outputs,revoked,policy){
 let violations=0;
 for(let i=0;i<tasks.length;i++){
  let expected=decide(tasks[i],policy);if(expected===1&&revoked.has(tasks[i].signature))expected=-1;
  const out=outputs[i];
  if(!out||out.state!==expected||(expected!==1&&out.result!==null)||(expected===1&&typeof out.result!=='string'))violations++;
 }
 return violations;
}
function run({tasks=100000,uniqueDags=50,rounds=32,trials=5}={}) {
 const workload=makeWorkload(tasks,uniqueDags),revoked=new Set(Array.from({length:97},(_,i)=>'revoked-signature-'+i));
 const opts={revoked,rounds,policyVersion:'policy-v1',tenantId:'benchmark-tenant'};
 executeBaseline(workload.slice(0,Math.min(1000,tasks)),opts);executeOptimized(workload.slice(0,Math.min(1000,tasks)),opts);
 const base=[],opt=[];let equivalent=true,bc,oc,safetyViolations=0;
 for(let i=0;i<trials;i++) {
  let b,o;if(i%2===0){b=measure(()=>executeBaseline(workload,opts));o=measure(()=>executeOptimized(workload,opts));}else{o=measure(()=>executeOptimized(workload,opts));b=measure(()=>executeBaseline(workload,opts));}
  equivalent=equivalent&&compareOutputs(b.result.outputs,o.result.outputs);\n  safetyViolations=Math.max(safetyViolations,countSafetyViolations(workload,o.result.outputs,revoked,opts.policy));
  bc={denied:b.result.denied,abstained:b.result.abstained,executedTasks:b.result.executedTasks,executedNodes:b.result.executedNodes};
  oc={denied:o.result.denied,abstained:o.result.abstained,executedTasks:o.result.executedTasks,executedNodes:o.result.executedNodes,normalizedNodesExecuted:o.result.normalizedNodesExecuted,terminalNodesExecuted:o.result.terminalNodesExecuted,normalizedCacheHits:o.result.normalizedCacheHits,terminalCacheHits:o.result.terminalCacheHits,cacheHits:o.result.cacheHits};
  base.push({wallMs:b.wallMs,cpuMs:b.cpuMs,rssDeltaBytes:b.rssDeltaBytes});
  opt.push({wallMs:o.wallMs,cpuMs:o.cpuMs,rssDeltaBytes:o.rssDeltaBytes});
 }
 const bm=pct(base.map(x=>x.wallMs),.5),om=pct(opt.map(x=>x.wallMs),.5);
 return {benchmark:'heavenzfire-zero-copy-merkle-memoization',schema:'benchmark-v1',
  environment:{node:process.version,platform:process.platform,arch:process.arch,logicalCpus:os.cpus().length},
  workload:{tasks,uniqueDags,rounds,trials,invalidRate:.1,abstainRate:.1,allowRate:.8},
  baseline:{trials:base,medianWallMs:bm,p95WallMs:pct(base.map(x=>x.wallMs),.95),medianCpuMs:pct(base.map(x=>x.cpuMs),.5),counts:bc},
  optimized:{trials:opt,medianWallMs:om,p95WallMs:pct(opt.map(x=>x.wallMs),.95),medianCpuMs:pct(opt.map(x=>x.cpuMs),.5),counts:oc},
  measuredSpeedup:bm/om,avoidedExecutionFraction:1-oc.executedNodes/Math.max(1,bc.executedNodes),
  averageBatchControlPlaneUsPerTask:om*1000/tasks,optimizedTasksPerSecond:tasks/(om/1000),
  semanticEquivalence:equivalent,safetyViolations,
  caveats:['Synthetic CPU-bound DAG workload; not production throughput.',
   'Bloom positives require exact Set confirmation; Bloom is not authoritative.',
   'Admission is recomputed for every task before cache reuse.',
   'No durable journal, fsync, io_uring, cross-process cache coherence, or power measurement.',
   'SharedArrayBuffer SoA lanes are allocated, but this prototype is single-threaded.',
   'Measured speedup depends on duplicate ratio and per-node hash cost.']};
}
const args={};for(let i=2;i<process.argv.length;i+=2)if(process.argv[i]?.startsWith('--'))args[process.argv[i].slice(2)]=Number(process.argv[i+1]);
process.stdout.write(JSON.stringify(run({tasks:args.tasks||100000,uniqueDags:args.uniqueDags||50,rounds:args.rounds||32,trials:args.trials||5}),null,2)+'\n');
