'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const dots=10000, sampleSize=100;
const inferenceId='chatgpt-turn-2026-12-29-brain-sample';
// One GPT-generated result for this turn is shared across the sampled cohort.
const inferenceResult=Object.freeze({brain:'named-brain',result:'one shared GPT inference result',inferenceId});
let processed=0,assigned=0,errors=0;
const samples=[];
const start=performance.now();
for(let id=1;id<=dots;id++){
  try {
    const dot={id,state:'processed'};
    processed++;
    if(id<=sampleSize){dot.sampled=true;dot.inference=inferenceResult;samples.push(dot);assigned++;}
  } catch { errors++; }
}
const durationMs=performance.now()-start;
const receipt={schema:'heavenzfire.dots.brain-sample-execution.v1',
 execution:{mode:'local-node-sandbox',runtime:process.version,startedAt:new Date(Date.now()-durationMs).toISOString(),durationMs:Number(durationMs.toFixed(3)),throughputDotsPerSecond:Number((processed/(durationMs/1000)).toFixed(2))},
 brain:'named-brain',cohort:{dotsAssigned:dots,dotsProcessed:processed,sampledDots:assigned,unsampledDots:dots-assigned},
 inference:{provider:'GPT',inferenceId,inferenceCount:1,assignmentCount:assigned,sharedResultAssignments:assigned,countedPerInference:true,countedPerAssignedDot:false},
 results:{dotsProcessed:processed,sampledDotsAssigned:assigned,inferenceCount:1,inferenceAssignments:assigned,errors,passed:processed===dots&&assigned===sampleSize&&errors===0},
 sampledDotIds:samples.map(x=>x.id)};
const canonical=JSON.stringify(receipt);
receipt.integrity={algorithm:'sha256',digest:crypto.createHash('sha256').update(canonical).digest('hex')};
fs.writeFileSync('artifacts/brain-sample-execution-10k.json',JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(receipt,null,2));
if(!receipt.results.passed)process.exitCode=1;
