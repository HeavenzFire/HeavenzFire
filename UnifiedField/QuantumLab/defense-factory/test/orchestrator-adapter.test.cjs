'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {runDefenseFactoryCouncil}=require('../src/orchestrator-adapter.cjs');
test('adapter persists a fail-closed council review without executing model output',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hfdf-council-'));
 try{
  const scan={generatedAt:new Date().toISOString(),scanner:{mode:'test'},summary:{filesHashed:1,findings:0},inventory:[{file:'x.js',sha256:'abc'}],findings:[]};
  const result=await runDefenseFactoryCouncil({scanReport:scan,outputDir:dir,invoke:async()=>({response:'generic output only',finishReason:'stop'}),maxParallel:1,maxTokens:128});
  assert.equal(result.releaseDecision,'HOLD');assert.ok(fs.existsSync(result.artifactPath));assert.ok(fs.existsSync(result.journalPath));
  const saved=JSON.parse(fs.readFileSync(result.artifactPath,'utf8'));
  assert.equal(saved.releaseDecision,'HOLD');assert.equal(saved.orchestrator.qualityGate.passed,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
