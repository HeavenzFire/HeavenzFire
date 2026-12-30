'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SwarmObservability, MetricsRegistry, redact } = require('./observability.cjs');
const { SpecialistRouter } = require('./specialist-router.cjs');
const { DotLeaseCoordinator } = require('./dot-lease-coordinator.cjs');
const { makeVote, decide } = require('./consensus.cjs');

test('10k events retain a fixed bounded ring buffer', () => {
  const o = new SwarmObservability({ capacity: 256 });
  for (let i=0;i<10000;i++) o.record('event', { index:i });
  const events=o.eventsSnapshot();
  assert.equal(events.length,256);
  assert.equal(events[0].index,9744);
  assert.equal(events.at(-1).index,9999);
  assert.equal(o.health().bufferedEvents,256);
});
test('sampled commit spans are complete and receipt-correlated', async () => {
  const o = new SwarmObservability({ capacity:128, sampleEvery:2 });
  await o.runSpan('route', { capability:'research' }, async () =>
    o.runSpan('lease', { dotId:'dot-1' }, async () =>
      o.runSpan('commit', { dotId:'dot-1' }, async () =>
        o.correlateReceipt({ receiptHash:'a'.repeat(64), dotId:'dot-1', capability:'research' }))));
  const events=o.eventsSnapshot(), starts=events.filter(e=>e.type==='span.start'), ends=events.filter(e=>e.type==='span.end'), receipt=events.find(e=>e.type==='audit.receipt');
  assert.equal(starts.length,3); assert.equal(ends.length,3);
  assert.ok(starts.every(s=>ends.some(e=>e.spanId===s.spanId && e.traceId===s.traceId)));
  assert.ok(receipt.traceId && receipt.spanId);
});
test('redacts secret keys and common credential values', () => {
  const value=redact({ authorization:'Bearer abcdefghijklmnopqrstuvwxyz', api_key:'hidden', note:'token sk-abcdefghijklmnopqr', nested:{password:'pw'} });
  assert.equal(value.authorization,'[REDACTED]'); assert.equal(value.api_key,'[REDACTED]');
  assert.ok(!JSON.stringify(value).includes('abcdefghijklmnopqr')); assert.equal(value.nested.password,'[REDACTED]');
  assert.equal(redact({prompt:'private prompt'}).prompt,'[REDACTED]');
});
test('metrics match ground truth and deterministic replay', () => {
  const o=new SwarmObservability();
  o.counter('swarm_admitted_total',3); o.counter('swarm_shed_total',2);
  o.gauge('swarm_queue_depth',7); o.histogram('swarm_lease_duration_ms',12);
  o.histogram('swarm_inference_quota_units',4);
  const replay=SwarmObservability.replay(o.eventsSnapshot());
  assert.deepEqual(replay,o.metrics.snapshot());
  assert.equal(replay.find(m=>m.name==='swarm_admitted_total').value,3);
  assert.equal(replay.find(m=>m.name==='swarm_shed_total').value,2);
  assert.equal(replay.find(m=>m.name==='swarm_queue_depth').value,7);
});
test('metric registry cardinality is bounded', () => { const m=new MetricsRegistry({maxSeries:8}); for(let i=0;i<10000;i++)m.inc('requests',1,{dot:'dot-'+i}); assert.equal(m.snapshot().length,8); assert.equal(m.droppedSeries,9992); });
test('health reports registry and errors', async () => {
  const o=new SwarmObservability();
  await assert.rejects(o.runSpan('failed-op',{},async()=>{throw new Error('no details');}));
  assert.equal(o.health().status,'ok'); assert.equal(o.health().errors,1);
});
test('routing, lease, commit and consensus paths emit telemetry', () => {
  const o=new SwarmObservability({capacity:256});
  const router=new SpecialistRouter({telemetry:o});
  const state=new Map();
  const store={
    insertIfAbsent(k,v){if(state.has(k))return{inserted:false};state.set(k,v);return{inserted:true};},
    update(k,fn){const next=fn(state.get(k));state.set(k,next);return{value:next};},
    get(k){return state.get(k)||null;}
  };
  const lease=new DotLeaseCoordinator({store,telemetry:o});
  let committed;
  o.runSpanSync('swarm.dispatch',{capability:'research'},()=>{
    const route=router.route({requiredCapabilities:['research'],dots:[{dotId:'d1',capabilities:['research'],health:'healthy'}]});
    assert.equal(route.dotId,'d1');
    const claimed=lease.claim('d1','worker',1000,100);
    committed=lease.commit('d1','worker',claimed.fence,{ok:true},101);
    assert.equal(committed.state,'COMMITTED');
    const votes=['a','b','c'].map(voterId=>makeVote({proposalHash:'a'.repeat(64),voterId,createdUtc:'2026-01-01T00:00:00.000Z'}));
    assert.equal(decide(votes,{telemetry:o}).outcome,'ACCEPT');
  });
  const events=o.eventsSnapshot();
  assert.ok(events.some(e=>e.type==='span.start'&&e.name==='routing.select'));
  assert.ok(events.some(e=>e.type==='span.start'&&e.name==='lease.claim'));
  assert.ok(events.some(e=>e.type==='span.start'&&e.name==='commit.finalize'));
  assert.ok(events.some(e=>e.type==='audit.receipt'&&e.receiptHash===committed.receiptHash));
  assert.ok(events.some(e=>e.type==='span.start'&&e.name==='consensus.decide'));
  const traceIds=events.filter(e=>e.type==='span.start'&&['swarm.dispatch','routing.select','lease.claim','commit.finalize','consensus.decide'].includes(e.name)).map(e=>e.traceId);
  assert.equal(new Set(traceIds).size,1,'routing, lease, commit and consensus share one dispatch trace');
  assert.equal(events.find(e=>e.type==='audit.receipt').traceId,traceIds[0]);
});
test('instrumentation P95 overhead is measured against a no-op baseline', () => {
  const o=new SwarmObservability({capacity:4096}), baseline=[], instrumented=[];
  for(let i=0;i<1000;i++){let t=process.hrtime.bigint();void(i);baseline.push(Number(process.hrtime.bigint()-t)/1e6);t=process.hrtime.bigint();o.record('bench',{i});instrumented.push(Number(process.hrtime.bigint()-t)/1e6);}
  const p95=a=>{a.sort((x,y)=>x-y);return a[Math.floor(a.length*.95)];};
  const measured={baselineP95Ms:p95(baseline),instrumentedP95Ms:p95(instrumented)};
  assert.ok(Number.isFinite(measured.baselineP95Ms)&&Number.isFinite(measured.instrumentedP95Ms));
  process.stdout.write('OBSERVABILITY_P95 '+JSON.stringify(measured)+'\\n');
});
