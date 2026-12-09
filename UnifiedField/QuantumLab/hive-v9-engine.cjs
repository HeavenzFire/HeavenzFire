'use strict';

// Aligned v9 Hive controller. All learning/routing signals are advisory;
// evaluatePolicy remains the only authority that can ALLOW an action.
const { DECISIONS, evaluatePolicy } = require('../FieldCore/ternary-policy-engine.cjs');

function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
}
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

class Rank2SwarmCF {
  constructor(workers, dimensions = 3, learningRate = 0.03) {
    if (!Number.isInteger(workers) || workers < 1 || !Number.isInteger(dimensions) || dimensions < 1) throw new RangeError('invalid factor dimensions');
    this.workers = workers; this.dimensions = dimensions; this.learningRate = learningRate;
    this.workerFactors = Array.from({length: workers}, (_,w) => Array.from({length:2},(_,k)=>Math.sin((w+1)*(k+1))*0.1));
    this.taskFactors = Array.from({length: dimensions}, (_,d) => [Math.cos(d+1)*0.1, Math.sin(d+1)*0.1]);
    this.samples = 0;
  }
  predict(worker, features) {
    if (!Number.isInteger(worker) || worker < 0 || worker >= this.workers || !Array.isArray(features) || features.length !== this.dimensions) throw new RangeError('invalid prediction input');
    let p=0; for(let d=0;d<this.dimensions;d++) for(let k=0;k<2;k++) p += this.workerFactors[worker][k]*this.taskFactors[d][k]*features[d];
    return p;
  }
  update(worker, features, observedAffinity) {
    const pred=this.predict(worker,features), err=clamp(observedAffinity,-1,1)-pred;
    for(let d=0;d<this.dimensions;d++) for(let k=0;k<2;k++) {
      const wf=this.workerFactors[worker][k], tf=this.taskFactors[d][k], x=features[d];
      this.workerFactors[worker][k] += this.learningRate*err*tf*x;
      this.taskFactors[d][k] += this.learningRate*err*wf*x;
    }
    this.samples++; return {prediction:pred,error:err};
  }
}

class Stigmergy {
  constructor(workers, types, evaporation=0.995) {
    this.workers=workers; this.types=types; this.evaporation=evaporation;
    this.trails=Array.from({length:types},()=>new Float64Array(workers));
  }
  choose(type) { const t=this.trails[type%this.types]; let best=0; for(let i=1;i<t.length;i++) if(t[i]>t[best])best=i; return best; }
  update(type,worker,success) {
    const t=this.trails[type%this.types]; for(let i=0;i<t.length;i++)t[i]*=this.evaporation;
    t[worker]=clamp(t[worker]+(success?1:-1),-20,20);
  }
}

class DenyOnlyMemo {
  constructor(){this.entries=new Map();}
  key(input){return stable({action:input?.action,taskId:input?.taskId,policy:input?.policy,evidence:input?.evidence,approval:input?.approval});}
  get(input){const e=this.entries.get(this.key(input)); return e?.decision===DECISIONS.DENY?e.decision:null;}
  set(input,decision){if(decision===DECISIONS.DENY)this.entries.set(this.key(input),{decision:DECISIONS.DENY});}
  get size(){return this.entries.size;}
}

function fusionVeto(features, detector, threshold=0.9) {
  if(!Array.isArray(features)||features.length!==10||features.some(x=>!Number.isFinite(x))) throw new TypeError('fusion requires ten finite dimensions');
  // Detector is veto-only: a high anomaly score can reject, never grant admission.
  const score=detector?detector(features):Math.sqrt(features.reduce((s,x)=>s+x*x,0)/10);
  return {veto:score>threshold,score};
}
function chooseSurfaceDistance(workerErrorRate,gateErrorRate){return workerErrorRate>gateErrorRate?5:1;}
function quorumRequired(evidenceSigma,threshold=0.35){return evidenceSigma>threshold?3:1;}

class BBRPacer {
  constructor(capacity){if(!Number.isInteger(capacity)||capacity<1)throw new RangeError('capacity must be positive');this.capacity=capacity;this.inFlight=0;this.queue=[];}
  submit(task){if(this.inFlight<this.capacity){this.inFlight++;return {state:'dispatched',task};}this.queue.push(task);return {state:'queued',task};}
  complete(){if(this.inFlight===0)throw new Error('no in-flight work');this.inFlight--;if(this.queue.length){const task=this.queue.shift();this.inFlight++;return {state:'dispatched',task};}return {state:'idle'};}
}
class Anycast {
  constructor(replicas=3){if(!Number.isInteger(replicas)||replicas<1)throw new RangeError('replicas must be positive');this.replicas=replicas;}
  run(attempt){let attempts=0;for(let i=0;i<this.replicas;i++){attempts++;if(attempt(i))return {success:true,attempts,failovers:attempts-1};}return {success:false,attempts,failovers:attempts-1};}
}
class GlymphaticPurger {
  constructor(coldAfter){this.coldAfter=coldAfter;this.lastActivity=0;this.purges=0;}
  touch(tick){this.lastActivity=tick;}
  maybePurge(tick,purge){if(tick-this.lastActivity<this.coldAfter)return false;purge();this.purges++;this.lastActivity=tick;return true;}
}
function fountainEnabled(lossRate,latencyBudget,threshold=0.15){return lossRate>=threshold&&latencyBudget>=1;}
function surfaceVote(votes){if(!Array.isArray(votes)||votes.length===0)throw new TypeError('votes required');const yes=votes.filter(Boolean).length;return yes>votes.length/2;}

class AlignedV9 {
  constructor(options={}) {
    this.workers=options.workers??5; this.types=options.types??8;
    this.policy=options.policy??{allowActions:['compute'],denyActions:['blocked'],requireApproval:false};
    this.swarm=new Rank2SwarmCF(this.workers,3);
    this.stigmergy=new Stigmergy(this.workers,this.types);
    this.denyMemo=new DenyOnlyMemo();
    this.pacer=new BBRPacer(options.inFlightCap??16);
    this.anycast=new Anycast(3);
    this.purger=new GlymphaticPurger(options.coldAfter??100);
  }
  chooseWorker(type,features) {
    let best=0,bestScore=-Infinity;
    for(let w=0;w<this.workers;w++){
      const score=this.swarm.predict(w,features)+this.stigmergy.trails[type%this.types][w];
      if(score>bestScore){bestScore=score;best=w;}
    }
    return best;
  }
  evaluate(task,context={}) {
    const input={action:task.action,taskId:task.id,policy:this.policy,evidence:task.evidence,approval:task.approval};
    const cached=this.denyMemo.get(input);
    if(cached===DECISIONS.DENY)return {decision:cached,source:'deny_memo',routed:false};
    const gate=evaluatePolicy(input);
    if(gate.decision!==DECISIONS.ALLOW){this.denyMemo.set(input,gate.decision);return {decision:gate.decision,source:'policy',routed:false};}
    const fusion=fusionVeto(task.features,context.detector,context.fusionThreshold??0.9);
    if(fusion.veto)return {decision:DECISIONS.DENY,source:'fusion_veto',routed:false,fusion};
    const distance=chooseSurfaceDistance(context.workerErrorRate??0,context.gateErrorRate??0);
    const quorum=quorumRequired(context.evidenceSigma??0);
    const worker=this.chooseWorker(task.type??0,task.features.slice(0,3));
    const paced=this.pacer.submit(task.id);
    return {decision:DECISIONS.ALLOW,source:'policy',routed:paced.state==='dispatched',queued:paced.state==='queued',worker,distance,quorum,fusion};
  }
  recordOutcome(type,worker,success,features){this.stigmergy.update(type,worker,success);this.swarm.update(worker,features,success?1:-1);}
}

class GossipMesh {
  constructor(workers,fanout=2){this.workers=workers;this.fanout=fanout;this.known=Array.from({length:workers},()=>new Set());}
  spread(origin,token){const visited=new Set([origin]),q=[origin];while(q.length){const n=q.shift();for(let j=1;j<=this.fanout;j++){const peer=(n+j)%this.workers;if(!visited.has(peer)){visited.add(peer);q.push(peer);}}}for(const n of visited)this.known[n].add(token);return visited.size;}
}
class ACOGlobal {
  constructor(workers,evaporation=.9){this.trails=new Float64Array(workers);this.evaporation=evaporation;}
  update(worker,reward){for(let i=0;i<this.trails.length;i++)this.trails[i]*=this.evaporation;this.trails[worker]+=reward;}
  choose(){let b=0;for(let i=1;i<this.trails.length;i++)if(this.trails[i]>this.trails[b])b=i;return b;}
}
class ImmuneDetectors {
  constructor(){this.detectors=[];}
  clone(features){this.detectors.push([...features]);}
  catches(features,radius=.1){return this.detectors.some(d=>d.every((v,i)=>Math.abs(v-features[i])<=radius));}
}
class AuctionScheduler {
  choose(bids){if(!Array.isArray(bids)||!bids.length)throw new TypeError('bids required');let best=0;for(let i=1;i<bids.length;i++)if(bids[i]<bids[best])best=i;return best;}
}
class CellularAutomataScheduler {
  choose(loads,cell){let best=cell%loads.length;for(const i of [(cell-1+loads.length)%loads.length,(cell+1)%loads.length])if(loads[i]<loads[best])best=i;return best;}
}

module.exports={Rank2SwarmCF,Stigmergy,DenyOnlyMemo,fusionVeto,chooseSurfaceDistance,quorumRequired,surfaceVote,BBRPacer,Anycast,GlymphaticPurger,fountainEnabled,AlignedV9,GossipMesh,ACOGlobal,ImmuneDetectors,AuctionScheduler,CellularAutomataScheduler};
