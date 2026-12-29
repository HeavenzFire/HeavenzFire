'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TransactionalStore } = require('./transactional-store.cjs');
const { MirrorMemory } = require('./mirror-memory.cjs');
const { SwarmOrchestrator } = require('./mirror-orchestrator.cjs');
const { createDefaultSpecialists } = require('./mirror-specialists.cjs');
const { QuotaGuard } = require('./mirror-quota.cjs');
const { consensusAcrossBrains } = require('./mirror-consensus.cjs');
const { IntegrationRegistry } = require('./mirror-integrations.cjs');
function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-mirror-')); const store = new TransactionalStore(path.join(dir, 'state')); return { dir, store, memory: new MirrorMemory({ store }), close: () => fs.rmSync(dir, { recursive: true, force: true }) }; }
test('rotation skips spinning work and schedules another thread without awaiting it', async () => {
 const f=fixture(); try { const integrations=new IntegrationRegistry(); const o=new SwarmOrchestrator({brains:['GPT','Gemini'],memory:f.memory,integrations}); o.addThread('a'); o.addThread('b'); const a=o.rotate(); let release; const wait=new Promise(r=>release=r); const running=o.run(a.threadId,()=>wait); const started=Date.now(); const b=o.rotate(); assert.equal(b.scheduled,true); assert.equal(b.threadId,'b'); assert.ok(Date.now()-started<50); release({contextTokens:1}); await running; } finally { f.close(); }
});
test('85 percent context compaction and fresh orchestrator recovery preserve exact thread state', async () => {
 const f=fixture(); try { const integrations=new IntegrationRegistry(); const o=new SwarmOrchestrator({brains:['GPT'],memory:f.memory,integrations,contextLimit:1000,compactAt:.85,summarize:async t=>'summary:'+JSON.stringify(t.payload)}); o.addThread('persist',{payload:{cursor:12,items:['a','b']}}); o.rotate(); await o.run('persist',async()=>({payload:{cursor:13,items:['a','b','c']},contextTokens:850})); const restored=new SwarmOrchestrator({brains:['GPT'],memory:new MirrorMemory({store:f.store}),integrations}); const thread=restored.restart('persist'); assert.equal(thread.state,'COMPACTED'); assert.equal(thread.payload.cursor,13); assert.deepEqual(thread.payload.items,['a','b','c']); assert.match(thread.summary,/cursor/); } finally { f.close(); }
});
test('COMMIT without valid approval is denied for every commit specialist', async () => {
 const r=createDefaultSpecialists(); for (const [contractId,action] of [['checkout-commit','submit-order'],['file-commit','apply-approved-write']]) { const auth=r.authorize({contractId,action,permission:'COMMIT'}); assert.equal(auth.allowed,false); assert.equal(auth.reason,'APPROVAL_REQUIRED'); }
});
test('quota guard starts with 74 percent remaining, routes bulk to GPT, research to Gemini, warns at 85%, and blocks over budget', () => {
 const q=new QuotaGuard({budgetUnits:20,initialUsedUnits:0,allocations:{GPT:.5,Gemini:.4,Muse:.1},windowEndsUtc:'2027-01-03T23:59:59.999Z'}); assert.equal(new QuotaGuard().snapshot().remaining,74); assert.equal(q.route({bulk:true}),'GPT'); assert.equal(q.route({research:true}),'Gemini'); for(let i=0;i<8;i++) assert.equal(q.record('GPT').allowed,true); for(let i=0;i<9;i++) assert.equal(q.record('Gemini').allowed,true); const warning=q.record('GPT'); assert.equal(warning.warning,true); assert.equal(q.record('GPT').allowed,true); assert.equal(q.record('GPT').allowed,false); assert.equal(q.snapshot().totalInferences,19);
});
test('cross-brain consensus reuses native engine and is byte-for-byte deterministic across 100 replays', () => {
 const input={proposal:{work:'mirror'},brains:['Muse','GPT','Gemini','GPT'],createdUtc:'2026-12-29T00:00:00.000Z'}; const first=consensusAcrossBrains(input); for(let i=0;i<100;i++) assert.deepEqual(consensusAcrossBrains(input),first); assert.equal(first.outcome,'ACCEPT'); assert.equal(first.voteCount,3);
});
test('kill switch halts synchronously under one second and audit receipts are emitted', async () => {
 const f=fixture(); try { const receipts=[]; const integrations=new IntegrationRegistry({audit:r=>receipts.push(r),memory:f.memory}); const specialists=createDefaultSpecialists(); const started=process.hrtime.bigint(); const stopped=integrations.halt(); const elapsed=Number(process.hrtime.bigint()-started)/1e6; assert.equal(stopped.halted,true); assert.ok(elapsed<1000); await assert.rejects(integrations.executeSpecialist({registry:specialists,request:{contractId:'login-read',action:'inspect-login-state',permission:'READ'},handler:async()=>1}),/SWARM_HALTED/); integrations.resume(); await integrations.executeSpecialist({registry:specialists,request:{contractId:'login-read',action:'inspect-login-state',permission:'READ'},handler:async()=>({ok:true})}); assert.equal(receipts.filter(r=>r.receiptHash).length,3); } finally { f.close(); }
});
test('integration health transitions healthy to degraded to down', async () => {
 const r=new IntegrationRegistry(); let mode=true; r.register({id:'adapter',probe:async()=>mode}); assert.equal(await r.check('adapter'),'healthy'); mode='degraded'; assert.equal(await r.check('adapter'),'degraded'); const bad=new IntegrationRegistry(); bad.register({id:'down',probe:async()=>{throw Error('offline')}}); assert.equal(await bad.check('down'),'down'); assert.equal((await r.checkAll()).adapter,'degraded');
});
test('memory rollback restores the last WAL checkpoint state', () => {
 const f=fixture(); try { f.memory.saveThread('x',{cursor:1}); f.memory.compact('checkpoint-one'); f.memory.saveThread('x',{cursor:2}); const restored=f.memory.rollbackToCheckpoint(); assert.equal(restored.threads.x.cursor,1); } finally { f.close(); }
});
