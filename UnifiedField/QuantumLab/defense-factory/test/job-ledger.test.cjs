'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {appendEvent,recoverInterrupted,acquireLock,releaseLock}=require('../src/job-ledger.cjs');
test('recovery marks interrupted cycles once and preserves monotonic cycle IDs',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hfdf-ledger-')),file=path.join(dir,'events.jsonl');
 try{
  appendEvent(file,{kind:'daily-cycle-started',runId:'a',cycle:7,startedAt:'now'});appendEvent(file,{kind:'daily-cycle-finished',runId:'b',cycle:6});
  const recovered=recoverInterrupted(file);assert.equal(recovered.latestCycle,7);assert.equal(recovered.interrupted.length,1);assert.equal(recovered.interrupted[0].runId,'a');
  assert.equal(recoverInterrupted(file).interrupted.length,0);
  appendEvent(file,{kind:'daily-cycle-started',runId:'c',cycle:8,startedAt:'later'});appendEvent(file,{kind:'daily-cycle-failed',runId:'c',cycle:8});
  assert.equal(recoverInterrupted(file).interrupted.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('runner lock is exclusive and releases only its owner lock',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hfdf-lock-')),file=path.join(dir,'runner.lock');
 try{const lock=acquireLock(file);assert.throws(()=>acquireLock(file),/already active/);releaseLock(lock);assert.equal(fs.existsSync(file),false);const again=acquireLock(file);releaseLock(again);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
