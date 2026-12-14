'use strict';
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { evaluatePolicy } = require('../../FieldCore/ternary-policy-engine.cjs');
const { bornProbabilities, dephaseQutrit, vonNeumannEntropy, entropyScreen } = require('../../FieldCore/qutrit-advisory-layer.cjs');

const COUNT = 100000;
const POLICY = Object.freeze({allowActions:['compute'],denyActions:['blocked'],requireApproval:false});
const AMPLITUDES = Object.freeze([{re:Math.sqrt(0.7),im:0},{re:0,im:Math.sqrt(0.2)},{re:Math.sqrt(0.1),im:0}]);
const ROOT = [Math.sqrt(0.8),Math.sqrt(0.1),Math.sqrt(0.1)];
const RHO = ROOT.map(x => ROOT.map(y => x*y));
const GAMMA = 0.8, DELTA_T = 1.25, THRESHOLD = 0.5;

function makeTasks() {
  const tasks = new Array(COUNT);
  for (let i=0;i<COUNT;i++) {
    const kind = i % 10;
    const action = kind === 0 ? 'compute' : kind < 5 ? 'blocked' : 'compute';
    const evidence = kind === 0 ? {status:'verified',refs:['fixture-'+i]}
      : kind < 5 ? {status:'verified',refs:['fixture-'+i]} : {status:'incomplete',refs:[]};
    tasks[i] = {action,policy:POLICY,evidence,taskId:'task-'+i};
  }
  return tasks;
}
const TASKS = makeTasks();

function run(mode) {
  let allow=0, deny=0, abstain=0, audited=0, entropyChecks=0, downgraded=0, checksum=0;
  const start = performance.now();
  for (const task of TASKS) {
    const base = evaluatePolicy(task);
    let decision = base.decision;
    if (mode !== 'classical') {
      const audit = bornProbabilities(AMPLITUDES);
      audited++;
      checksum = (checksum + Math.round(audit.probabilities[0]*1000)) >>> 0;
    }
    if (mode === 'entropy' && decision === 1) {
      const evolved = dephaseQutrit(RHO, GAMMA, DELTA_T);
      const entropy = vonNeumannEntropy(evolved);
      entropyChecks++;
      const screened = entropyScreen(decision, entropy, THRESHOLD);
      decision = screened.decision;
      if (screened.downgraded) downgraded++;
    }
    if (decision === 1) allow++;
    else if (decision === -1) deny++;
    else abstain++;
    checksum = (checksum + decision + 2) >>> 0;
  }
  return {elapsedMs:performance.now()-start,allow,deny,abstain,audited,entropyChecks,downgraded,checksum};
}
function median(values) { const s=[...values].sort((a,b)=>a-b); return s[Math.floor(s.length/2)]; }
function summarize(values) { const m=median(values); return {medianMs:m,p25Ms:[...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*0.25)],p75Ms:[...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*0.75)],tasksPerSecond:Math.round(COUNT/(m/1000))}; }
function measure(mode) {
  const samples=[];
  let counts;
  for(let i=0;i<6;i++) {
    const result=run(mode);
    if(i===0) counts=result;
    else samples.push(result.elapsedMs);
  }
  return {mode, inputTasks:COUNT, warmups:1, repetitions:5, timing:summarize(samples),
    decisions:{allow:counts.allow,deny:counts.deny,abstain:counts.abstain},
    auditRows:counts.audited,entropyChecks:counts.entropyChecks,downgraded:counts.downgraded,checksum:counts.checksum};
}
const classical=measure('classical'), born=measure('born'), entropy=measure('entropy');
if(born.decisions.allow!==classical.decisions.allow || born.decisions.deny!==classical.decisions.deny || born.decisions.abstain!==classical.decisions.abstain) throw new Error('Born audit changed classical decisions');
if(entropy.decisions.allow>classical.decisions.allow || entropy.decisions.deny!==classical.decisions.deny || entropy.decisions.abstain<classical.decisions.abstain) throw new Error('Entropy screen violated monotonic downgrade invariant');
process.stdout.write(JSON.stringify({
  schema:'heavenzfire.qutrit-advisory-benchmark.v1',status:'SYNTHETIC_BENCHMARK',
  environment:{platform:process.platform,arch:process.arch,node:process.version,cpu:os.cpus()[0]?.model||'unknown',logicalCpus:os.cpus().length},
  workload:{tasks:COUNT,allowFraction:0.1,denyFraction:0.4,abstainFraction:0.5},
  modes:[classical,born,entropy],
  policy:{classicalGateAuthoritative:true,bornAuditCanChangeDecision:false,entropyCanOnlyDowngradeAllow:true,productionEnabled:false},
  energy:{status:'UNMEASURED'},
  limitations:['Synthetic single-process Node.js benchmark.','Real-symmetric 3x3 density matrices only; no full complex Lindblad solver.','Entropy threshold is an engineering policy, not a physical theorem.','No production scheduler integration or energy measurement.']
},null,2)+'\n');
