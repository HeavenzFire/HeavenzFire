'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createQuotaScheduler } = require('./quota-scheduler.cjs');
const fixture = () => ({
  gpt: { provider: 'openai', model: 'gpt-test', budgetUnits: 10000, capabilities: ['chat','code'] },
  gemini: { provider: 'gemini', model: 'gemini-test', budgetUnits: 10000, capabilities: ['chat','code'] },
  muse: { provider: 'muse', model: 'muse-test', budgetUnits: 10000, capabilities: ['chat'] }
});
test('hard budgets cannot be reserved or spent beyond 74 percent', () => {
  const s = createQuotaScheduler({ brains: { gpt: { provider: 'openai', budgetUnits: 10000 } }, softRatio: .74, hardRatio: .74 });
  for (let i=0;i<74;i++) { const d=s.choose({ preferredBrain:'openai', estimatedUnits:100 }); assert.equal(d.brain,'gpt'); s.settle(d,100); }
  assert.equal(s.choose({ preferredBrain:'openai', estimatedUnits:1 }).reason, 'quota_exhausted');
  assert.ok(s.snapshot().usage.gpt <= 7400);
});
test('Muse share remains minimal and cannot exceed its aggregate cap', () => {
  const s = createQuotaScheduler({ brains: fixture(), softRatio:.74, hardRatio:.74, museMaxShare:.02 });
  const cap=s.snapshot().museCap;
  for(let i=0;i<cap;i++){const d=s.choose({preferredBrain:'muse',estimatedUnits:1,soft:false});if(!d.brain)break;s.settle(d,1);}
  assert.ok(s.snapshot().usage.muse <= cap);
});
test('provider-name preference resolves to the configured brain id', () => {
  const s=createQuotaScheduler({brains:{gpt:{provider:'openai',budgetUnits:1000},gemini:{provider:'gemini',budgetUnits:1000}}});
  const d=s.choose({preferredBrain:'openai',estimatedUnits:1});
  assert.equal(d.brain,'gpt');
  assert.equal(d.reason,'preferred_or_best_remaining');
});
test('capability and health filter routes; deterministic replay is stable', () => {
  const s=createQuotaScheduler({brains:fixture()});
  const requests=Array.from({length:100},(_,i)=>({capability:i%2?'code':'chat',preferredBrain:i%3?'gpt':'gemini',estimatedUnits:1}));
  assert.deepEqual(s.replay(requests),s.replay(requests));
  const unhealthy={...fixture(),gpt:{...fixture().gpt,healthy:false}};
  assert.notEqual(createQuotaScheduler({brains:unhealthy}).choose({preferredBrain:'gpt'}).brain,'gpt');
});
test('deferred queue preserves each item and expires only after its deadline', async () => {
  const s=createQuotaScheduler({brains:{gpt:{budgetUnits:10,remainingUnits:0,capabilities:['chat']},gemini:{budgetUnits:10,remainingUnits:0,capabilities:['chat']}}});
  const p=s.schedule({estimatedUnits:1,deadlineAt:Date.now()+30},async()=>({ok:true}));
  await assert.rejects(p,e=>e.code==='QUOTA_DEADLINE_EXPIRED');
  assert.equal(s.snapshot().queueDepth,0);
});
test('soft-limit deferral is retained and dispatched when reserved capacity returns', async () => {
  const s=createQuotaScheduler({brains:{gpt:{budgetUnits:100,capabilities:['chat']}},softRatio:.68,hardRatio:.74});
  const held=s.choose({estimatedUnits:68});
  let ran=false;
  const pending=s.schedule({estimatedUnits:1,deadlineAt:Date.now()+1000},async()=>{ran=true;return {ok:true};});
  assert.equal(s.snapshot().queueDepth,1);
  s.settle(held,0);
  const result=await pending;
  assert.equal(ran,true);
  assert.equal(result.ok,true);
  assert.equal(s.snapshot().queueDepth,0);
});
test('10k deterministic scheduling decisions meet throughput and p95 gate', () => {
  const s=createQuotaScheduler({brains:fixture(),softRatio:1,hardRatio:1,museMaxShare:.02});
  const samples=[];
  for(let i=0;i<10000;i++){const t=process.hrtime.bigint();const d=s.choose({preferredBrain:i%2?'gpt':'gemini',estimatedUnits:1});if(d.brain)s.settle(d,1);samples.push(Number(process.hrtime.bigint()-t)/1e6);}
  samples.sort((a,b)=>a-b);
  assert.ok(10000/(samples.reduce((a,b)=>a+b,0)/1000)>1000);
  assert.ok(samples[Math.floor(samples.length*.95)]<5);
});
test('settlement cannot exceed a reservation',()=>{const s=createQuotaScheduler({brains:fixture()});const d=s.choose({estimatedUnits:4});assert.throws(()=>s.settle(d,5),/actual_usage_exceeds_reservation/);});
