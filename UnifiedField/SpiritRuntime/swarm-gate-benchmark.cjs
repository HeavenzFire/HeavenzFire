'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{performance}=require('node:perf_hooks');
const {CapabilityNegotiator}=require('./capability-negotiation.cjs');
const {SpecialistRouter}=require('./specialist-router.cjs');
const {ReputationLedger}=require('./reputation-ledger.cjs');
const {SelfHealingMonitor}=require('./self-healing.cjs');
const {weightedConsensus}=require('./weighted-consensus.cjs');
const {TransactionalStore}=require('./transactional-store.cjs');
const {DotLeaseCoordinator}=require('./dot-lease-coordinator.cjs');
const {runScaleProof}=require('./swarm-scale-proof.cjs');
const p95=a=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1]||0;
const ms=fn=>{const t=process.hrtime.bigint();fn();return Number(process.hrtime.bigint()-t)/1e6;};
(async()=>{
 const negotiation=[],routerTimes=[],recovery=[],iterations=1000;
 for(let i=0;i<iterations;i++){
  const n=new CapabilityNegotiator({localP95Ms:1}),input={id:'n'+i,taskRequest:{id:'t'+i,schemaVersion:'2.1.0',requiredCapabilities:['planning']},dotCapability:{dotId:'d'+i,schemaVersion:'2.1.2',capabilities:['planning','routing']}};
  negotiation.push(ms(()=>{n.request(input);n.commit(input.id);}));
 }
 let routingCorrect=0;const router=new SpecialistRouter({reputation:()=>.9}),dots=Array.from({length:64},(_,i)=>({dotId:'dot-'+String(i).padStart(3,'0'),capabilities:i%4===0?['planning','research']:['planning'],health:'healthy',loadRatio:(i%10)/10,quotaRatio:(i%7)/7}));
 for(let i=0;i<iterations;i++)routerTimes.push(ms(()=>{const selected=router.route({requiredCapabilities:['planning','research'],dots});if(!selected.dotId)throw new Error('ROUTE_NO_MATCH');const chosen=dots.find(d=>d.dotId===selected.dotId);if(chosen&&['planning','research'].every(c=>chosen.capabilities.includes(c)))routingCorrect++;}));
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hf-swarm-gates-'));
 let recoveryGate;
 try{
  const store=new TransactionalStore(path.join(tmp,'leases.wal'),{compactEvery:0}),leases=new DotLeaseCoordinator({store}),monitor=new SelfHealingMonitor({leases,missedLimit:3,leaseMs:100000});
  for(let i=0;i<100;i++){const id='recovery-'+i,now=1000+i*10,lease=leases.claim(id,'old-'+i,100000,now);recovery.push(ms(()=>{monitor.missedHeartbeat(id,{worker:'old-'+i,fence:lease.fence,replacementWorker:'new-'+i,now:now+1});monitor.missedHeartbeat(id,{worker:'old-'+i,fence:lease.fence,replacementWorker:'new-'+i,now:now+2});recoveryGate=monitor.missedHeartbeat(id,{worker:'old-'+i,fence:lease.fence,replacementWorker:'new-'+i,now:now+3});if(!recoveryGate.reassigned)throw new Error('RECOVERY_NOT_REASSIGNED');}));}
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
 const consensusInput={proposal:{plan:'measured-gate'},brains:['GPT','Gemini','Muse','Dot-A'],createdUtc:'2026-12-29T00:00:00.000Z',reputation:()=>.8,capabilityWeight:()=>1};
 const first=weightedConsensus(consensusInput);let consensusMatches=0;for(let i=0;i<100;i++)if(weightedConsensus(consensusInput).decisionHash===first.decisionHash)consensusMatches++;
 const scale=await runScaleProof(10000,{batchSize:Number(process.env.SWARM_BATCH_SIZE||250),shards:Number(process.env.SWARM_SHARDS||16)});
 const result={schema:'heavenzfire.swarm-gate-benchmark.v1',mode:'measured in-process microbenchmark; not distributed agents or model inference',iterations:{negotiation:iterations,routing:iterations,recovery:recovery.length,consensusReplay:100},negotiationP95Ms:p95(negotiation),routingP95Ms:p95(routerTimes),routingAccuracy:routingCorrect/iterations,recoveryP95Ms:p95(recovery),consensusDeterministic:consensusMatches+'/100',consensusMatches,scale,memory:{rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed,totalMemoryBytes:os.totalmem()},configuration:{batchSize:scale.batchSize,shards:scale.shards}};
 if(!(result.negotiationP95Ms<50))throw new Error('NEGOTIATION_P95_GATE');
 if(!(result.routingP95Ms<200&&result.routingAccuracy===1))throw new Error('ROUTING_GATE');
 if(!(result.recoveryP95Ms<2000))throw new Error('RECOVERY_P95_GATE');
 if(consensusMatches!==100)throw new Error('CONSENSUS_REPLAY_GATE');
 if(scale.dotsProcessed!==10000||scale.lost!==0||scale.duplicates!==0)throw new Error('SCALE_COMPLETENESS_GATE');
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
})().catch(e=>{process.stderr.write((e.stack||String(e))+'\n');process.exitCode=1;});
