import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { EvidenceLedger, TaskQueue, WorkerPool, captureFileEvidence, evaluateConsensus, runTask } from './swarm-orchestrator.mjs';
const digest = s => createHash('sha256').update(s).digest('hex');
test('ledger serializes concurrent appends and detects tampering', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'hf-ledger-')), file=path.join(dir,'ledger.jsonl');
 try { const l=await new EvidenceLedger(file).open(); await Promise.all(Array.from({length:12},(_,i)=>l.append('test_event',{i})));
  assert.equal((await new EvidenceLedger(file).open()).events.length,12);
  await writeFile(file,(await readFile(file,'utf8')).replace('"i":0','"i":99'));
  await assert.rejects(() => new EvidenceLedger(file).open(),/integrity failure/);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test('proposer cannot grade itself and evidence IDs must resolve', () => {
 const ev=[{id:'ev-pass',sourceType:'file',content:'PASS',sha256:digest('PASS')}];
 const v=[{workerId:'w2',decision:'accept',confidence:.95,unsupportedClaims:[]},{workerId:'w3',decision:'accept',confidence:.91,unsupportedClaims:[]}];
 assert.equal(evaluateConsensus([{workerId:'w1',decision:'accept',confidence:.99,unsupportedClaims:[]},v[1]],'w1',ev,['ev-pass']).accepted,false);
 assert.equal(evaluateConsensus([v[0],v[0]],'w1',ev,['ev-pass']).accepted,false);
 assert.equal(evaluateConsensus(v,'w1',ev,['ev-missing']).accepted,false);
 assert.equal(evaluateConsensus(v,'w1',ev,['ev-pass']).accepted,true);
 assert.equal(evaluateConsensus([{...v[0],unsupportedClaims:['unsupported']},v[1]],'w1',ev,['ev-pass']).accepted,false);
});
test('rotating proposer and verifiers exclude self-review', async () => {
 const p=new WorkerPool({concurrency:1,maxLogical:5,initial:3});
 const a=p.nextProposer(), av=p.selectVerifiers(a.id);
 assert.equal(av.length,2); assert.equal(av.some(v=>v.id===a.id),false);
 const grown=await p.grow({consensus:true,evidenceCount:1}); assert.equal(grown.id,'worker-004');
 const b=p.nextProposer(), bv=p.selectVerifiers(b.id); assert.equal(bv.length,2); assert.equal(bv.some(v=>v.id===b.id),false);
});
test('inference semaphore never exceeds configured concurrency', async () => {
 const p=new WorkerPool({concurrency:1,maxLogical:4,initial:3}); let active=0,peak=0;
 await Promise.all([1,2,3,4].map(i=>p.run({id:'w'+i},async()=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;})));
 assert.equal(peak,1);
});
test('runTask cross-verifies with two other workers and grows only on file evidence', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'hf-run-'));
 try {
  const ledger=await new EvidenceLedger(path.join(dir,'ledger.jsonl')).open();
  const evidenceFile=path.join(dir,'source.txt'); await writeFile(evidenceFile,'PASS: all checks');
  const ev=await captureFileEvidence(ledger,evidenceFile);
  const pool=new WorkerPool({concurrency:1,maxLogical:4,initial:3});
  const replies=[JSON.stringify({proposal:'The check passed.',claims:['test passed'],evidenceIds:[ev.id]}),
   JSON.stringify({decision:'accept',confidence:.95,reasons:[],unsupportedClaims:[]}),
   JSON.stringify({decision:'accept',confidence:.94,reasons:[],unsupportedClaims:[]})];
  const result=await runTask({task:{id:'t-run',prompt:'Summarize the test result',evidenceIds:[ev.id]},ledger,pool,chat:async()=>replies.shift()});
  assert.equal(result.consensus.accepted,true); assert.equal(result.votes.length,2);
  assert.equal(result.votes.some(v=>v.workerId===result.proposerId),false);
  assert.equal(result.growth.id,'worker-004');
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test('task queue persists leases, retries, renewal and completion', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'hf-queue-')), file=path.join(dir,'ledger.jsonl');
 try {
  const ledger=await new EvidenceLedger(file).open(), q=await new TaskQueue(ledger,{maxAttempts:2}).open();
  await q.enqueue({id:'t-1',prompt:'verify',evidenceIds:[]});
  const first=await q.claim('scheduler'); assert.equal(first.attempts,1);
  await q.renew('t-1',first.leaseToken); await q.fail('t-1',first.leaseToken,'temporary failure');
  const reopened=await new TaskQueue(await new EvidenceLedger(file).open(),{maxAttempts:2}).open();
  assert.equal(reopened.pendingCount,1);
  const second=await reopened.claim('scheduler'); assert.equal(second.attempts,2);
  await reopened.complete('t-1',second.leaseToken,{ok:true});
  const finalQueue=await new TaskQueue(await new EvidenceLedger(file).open()).open();
  assert.equal(finalQueue.tasks.get('t-1').status,'completed');
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test('expired task lease is recovered on queue reopen', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'hf-lease-')), file=path.join(dir,'ledger.jsonl');
 try {
  const ledger=await new EvidenceLedger(file).open(), q=await new TaskQueue(ledger,{leaseMs:1}).open();
  await q.enqueue({id:'lease-task',prompt:'verify'}); await q.claim('worker');
  await new Promise(r=>setTimeout(r,5));
  const recovered=await new TaskQueue(await new EvidenceLedger(file).open(),{leaseMs:1}).open();
  assert.equal(recovered.pendingCount,1);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test('growth requires consensus, evidence and a resource slot', async () => {
 const p=new WorkerPool({concurrency:0,maxLogical:4,initial:3});
 assert.equal(await p.grow({consensus:true,evidenceCount:1}),null); p.concurrency=1;
 assert.equal(await p.grow({consensus:false,evidenceCount:1}),null);
 assert.equal(await p.grow({consensus:true,evidenceCount:0}),null);
 assert.equal((await p.grow({consensus:true,evidenceCount:1})).id,'worker-004');
});
test('file evidence adapter hashes selected bytes and refuses missing paths', async () => {
 const dir=await mkdtemp(path.join(os.tmpdir(),'hf-evidence-'));
 try { const ledger=await new EvidenceLedger(path.join(dir,'ledger.jsonl')).open();
  const file=path.join(dir,'evidence.txt'); await writeFile(file,'PASS');
  const e=await captureFileEvidence(ledger,file);
  assert.equal(e.sha256,digest('PASS')); assert.equal(e.sourceType,'file');
  await assert.rejects(() => captureFileEvidence(ledger,path.join(dir,'missing.txt')));
 } finally { await rm(dir,{recursive:true,force:true}); }
});