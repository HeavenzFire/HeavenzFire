'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const script=path.join(__dirname,'execute-brain-sample-10k.cjs');
function run(env){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-brain-sample-'));
  const result=spawnSync(process.execPath,[script,dir],{
    encoding:'utf8',
    env:{...process.env,BRAIN_SAMPLE_RESULT:'',BRAIN_SAMPLE_INFERENCE_ID:'',BRAIN_SAMPLE_PROVIDER:'',...env}
  });
  const receipt=JSON.parse(fs.readFileSync(path.join(dir,'brain-sample-execution-10k.json'),'utf8'));
  fs.rmSync(dir,{recursive:true,force:true});
  return {result,receipt};
}

test('missing inference result fails closed with zero inference and zero assignments',()=>{
  const {result,receipt}=run({});
  assert.equal(result.status,1);
  assert.equal(receipt.results.dotsProcessed,10000);
  assert.equal(receipt.results.sampledDotsAssigned,0);
  assert.equal(receipt.results.inferenceCount,0);
  assert.equal(receipt.results.inferenceAssignments,0);
  assert.equal(receipt.inference.status,'fail-closed-no-result');
  assert.equal(receipt.results.failClosed,true);
  assert.equal(receipt.results.passed,false);
  assert.deepEqual(receipt.sampledDotIds,[]);
});

test('provided inference result is counted once and assigned to exactly 100 sampled dots',()=>{
  const {result,receipt}=run({
    BRAIN_SAMPLE_RESULT:'externally supplied named-brain result',
    BRAIN_SAMPLE_INFERENCE_ID:'test-inference-001',
    BRAIN_SAMPLE_PROVIDER:'test-provider'
  });
  assert.equal(result.status,0);
  assert.equal(receipt.results.dotsProcessed,10000);
  assert.equal(receipt.results.sampledDotsAssigned,100);
  assert.equal(receipt.results.inferenceCount,1);
  assert.equal(receipt.results.inferenceAssignments,100);
  assert.equal(receipt.inference.status,'provided-result-assigned');
  assert.equal(receipt.inference.provider,'test-provider');
  assert.equal(receipt.inference.inferenceId,'test-inference-001');
  assert.match(receipt.inference.resultSha256,/^[a-f0-9]{64}$/);
  assert.equal(receipt.results.failClosed,false);
  assert.equal(receipt.results.passed,true);
  assert.equal(receipt.sampledDotIds.length,100);
  assert.equal(new Set(receipt.sampledDotIds).size,100);
});

test('whitespace-only inference result fails closed',()=>{
  const {result,receipt}=run({BRAIN_SAMPLE_RESULT:'   \t  '});
  assert.equal(result.status,1);
  assert.equal(receipt.results.inferenceCount,0);
  assert.equal(receipt.results.sampledDotsAssigned,0);
});
