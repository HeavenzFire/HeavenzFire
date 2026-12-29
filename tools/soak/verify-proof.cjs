'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const d=__dirname,b=fs.readFileSync(path.join(d,'proof.json')),p=JSON.parse(b),s=Buffer.from(fs.readFileSync(path.join(d,'proof.sig'),'utf8').trim(),'base64'),k=fs.readFileSync(path.join(d,'proof.pub'));
assert.equal(crypto.verify(null,b,k,s),true,'Ed25519 signature');
assert.equal(p.schema,'heavenzfire.sustained-soak.proof.v1');assert.equal(p.workload.totalDots,30000);assert.equal(p.workload.uniqueDotIds,30000);assert.equal(p.recovery.orchestratorKillRestarts,3);assert.equal(p.recovery.killRecords.length,3);assert.equal(p.constraints.inferenceCount,0);
for(let i=0;i<3;i++){assert.equal(p.metrics[i].batch,i+1);assert.equal(p.metrics[i].completed,10000);assert.equal(p.recovery.killRecords[i].signal,'SIGKILL');}
assert.equal(p.result,'HOLD_MEMORY_DRIFT_NOT_MEASURED');
console.log('PASS signed proof structure; 30,000 receipts; 3 SIGKILL recoveries; inference=0; memory gate HOLD');