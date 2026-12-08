'use strict';
const { runSimulation, createSimulation, stepSimulation, setNodeAvailability, circularMetrics } = require('./phase-lock-144.cjs');
const seeds=[144,369];
const couplings=[1,2,4];
const bridges=[4,12,72];
const spreads=[0,0.05,0.2];
const rows=[];
for (const seed of seeds) for (const coupling of couplings) for (const bridgeCount of bridges) for (const frequencySpread of spreads) {
  const r=runSimulation({seed,coupling,bridgeCount,frequencySpread,maxSteps:600});
  rows.push({seed,coupling,bridgeCount,frequencySpread,converged:r.result.converged,steps:r.result.convergenceStep,coherence:r.result.coherence,maxPhaseError:r.result.maxPhaseError,messages:r.result.simulatedDirectedMessages});
}
function median(xs){const a=[...xs].sort((x,y)=>x-y);return a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2;}
const groups=[];
for(const coupling of couplings) for(const bridgeCount of bridges) for(const frequencySpread of spreads){
 const g=rows.filter(x=>x.coupling===coupling&&x.bridgeCount===bridgeCount&&x.frequencySpread===frequencySpread);
 const ok=g.filter(x=>x.converged);
 groups.push({coupling,bridgeCount,frequencySpread,runs:g.length,converged:ok.length,rate:ok.length/g.length,medianSteps:ok.length?median(ok.map(x=>x.steps)):null,worstMaxError:Math.max(...g.map(x=>x.maxPhaseError??0))});
}
const recovery=[];
for(const offlineCount of [9,18,36,72]){
 const sim=createSimulation({seed:144,coupling:4,bridgeCount:72});
 for(let i=0;i<20;i++)stepSimulation(sim);
 const ids=Array.from({length:offlineCount},(_,i)=>i);
 const before=setNodeAvailability(sim,ids,false);
 for(let i=0;i<300;i++)stepSimulation(sim);
 const during=circularMetrics(sim.phases,sim.active);
 const after=setNodeAvailability(sim,ids,true);
 let recoverySteps=null;
 for(let i=1;i<=1800;i++){const m=stepSimulation(sim);if(m.coherence>=0.98&&m.maxPhaseError<=0.25){recoverySteps=i;break;}}
 const final=circularMetrics(sim.phases,sim.active);
 recovery.push({offlineCount,activeDuring: during.activeCount,coherenceBeforeRejoin:after.coherence,maxErrorBeforeRejoin:after.maxPhaseError,recoverySteps,finalCoherence:final.coherence,finalMaxError:final.maxPhaseError,withinHorizon:recoverySteps!==null});
}
const summary={
 model:'144-role classical coupled-phase simulation',
 sweep:{seeds,couplings,bridges,frequencySpreads:spreads,maxSteps:600,totalRuns:rows.length,converged:rows.filter(x=>x.converged).length,failed:rows.filter(x=>!x.converged).length},
 byConfiguration:groups,
 recovery,
 limitations:['Single deterministic seed per run; 2 seeds per configuration only','600-step convergence horizon; failure means not reached within horizon, not mathematical impossibility','Simulated message counts are not network traffic','No live agents or physical oscillators are measured']
};
require('fs').writeFileSync('phase-lock-sensitivity-results.json',JSON.stringify({summary,rows},null,2));
console.log(JSON.stringify(summary,null,2));
