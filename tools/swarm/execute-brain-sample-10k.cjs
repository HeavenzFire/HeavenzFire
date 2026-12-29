'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');

const dots=10000, sampleSize=100;
const suppliedResult=typeof process.env.BRAIN_SAMPLE_RESULT==='string'
  ? process.env.BRAIN_SAMPLE_RESULT.trim() : '';
const hasInferenceResult=suppliedResult.length>0;
const inferenceId=(process.env.BRAIN_SAMPLE_INFERENCE_ID||'').trim()||null;
const provider=(process.env.BRAIN_SAMPLE_PROVIDER||'external').trim()||'external';
const inferenceResult=hasInferenceResult
  ? Object.freeze({brain:'named-brain',result:suppliedResult,inferenceId})
  : null;

let processed=0,assigned=0,errors=0;
const samples=[];
const start=performance.now();
for(let id=1;id<=dots;id++){
  try{
    const dot={id,state:'processed'};
    processed++;
    if(id<=sampleSize){
      dot.sampled=true;
      if(inferenceResult){
        dot.inference=inferenceResult;
        samples.push(dot);
        assigned++;
      }
    }
  }catch{errors++;}
}
const durationMs=performance.now()-start;
const resultDigest=hasInferenceResult
  ? crypto.createHash('sha256').update(suppliedResult,'utf8').digest('hex') : null;
const inferenceCount=hasInferenceResult?1:0;
const inferenceStatus=hasInferenceResult?'provided-result-assigned':'fail-closed-no-result';
const receipt={
  schema:'heavenzfire.dots.brain-sample-execution.v2',
  execution:{
    mode:'local-node-sandbox',runtime:process.version,
    startedAt:new Date(Date.now()-durationMs).toISOString(),
    durationMs:Number(durationMs.toFixed(3)),
    throughputDotsPerSecond:Number((processed/(durationMs/1000)).toFixed(2))
  },
  brain:'named-brain',
  cohort:{
    dotsAssigned:dots,dotsProcessed:processed,
    sampledDots:sampleSize,sampledDotsAssigned:assigned,
    unsampledDots:dots-sampleSize
  },
  inference:{
    provider:hasInferenceResult?provider:null,
    inferenceId:hasInferenceResult?inferenceId:null,
    status:inferenceStatus,
    resultSource:hasInferenceResult?'environment:BRAIN_SAMPLE_RESULT':null,
    resultSha256:resultDigest,
    inferenceCount,assignmentCount:assigned,
    sharedResultAssignments:assigned,
    countedPerInference:true,countedPerAssignedDot:false
  },
  results:{
    dotsProcessed:processed,sampledDotsAssigned:assigned,
    inferenceCount,inferenceAssignments:assigned,errors,
    failClosed:!hasInferenceResult,
    passed:processed===dots&&errors===0&&hasInferenceResult&&assigned===sampleSize
  },
  sampledDotIds:samples.map(x=>x.id)
};
const canonical=JSON.stringify(receipt);
receipt.integrity={
  algorithm:'sha256',
  digest:crypto.createHash('sha256').update(canonical).digest('hex')
};
const outDir=process.argv[2]||path.join('artifacts','brain-sample-execution-10k');
fs.mkdirSync(outDir,{recursive:true});
const outputPath=path.join(outDir,'brain-sample-execution-10k.json');
fs.writeFileSync(outputPath,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
process.stdout.write(JSON.stringify(receipt,null,2)+'\n');
if(!receipt.results.passed)process.exitCode=1;
