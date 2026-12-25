'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createMonitorService,validateUrl,public4}=require('../monitor.cjs');
const A='tenant-a-test-token-0123456789abcdef',B='tenant-b-test-token-0123456789abcdef',h=k=>({authorization:'Bearer '+k,'content-type':'application/json'});
async function fixture(t,probe=async()=>({outcome:'up',statusCode:200,latencyMs:12,tlsValidTo:null,tlsDaysRemaining:null,checkedAt:new Date().toISOString(),durationMs:12,errorCode:null})){const state=await fs.mkdtemp(path.join(os.tmpdir(),'hfmon-')),svc=createMonitorService({stateDir:state,apiKeys:'a:'+A+',b:'+B,probe,schedule:false}),server=svc.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(state,{recursive:true,force:true});});return'http://127.0.0.1:'+server.address().port;}
test('health redacts credentials',async t=>{const b=await fixture(t),r=await fetch(b+'/health'),v=await r.json();assert.equal(r.status,200);assert.equal(v.ok,true);assert.equal(JSON.stringify(v).includes(A),false);});
test('API requires tenant bearer authentication',async t=>{const b=await fixture(t);assert.equal((await fetch(b+'/v1/targets')).status,401);assert.equal((await fetch(b+'/v1/targets',{headers:h('bad')})).status,401);});
test('URL validation rejects unsafe schemes, local addresses, credentials and ports',()=>{assert.equal(validateUrl('https://example.com/health').hostname,'example.com');for(const u of ['http://example.com','https://localhost','https://127.0.0.1','https://u:p@example.com','https://example.com:8443'])assert.throws(()=>validateUrl(u));});
test('public IPv4 filter rejects private and reserved ranges',()=>{assert.equal(public4('1.1.1.1'),true);for(const ip of ['10.0.0.1','127.0.0.1','169.254.1.1','172.16.0.1','192.168.1.1','198.18.0.1','203.0.113.1','224.0.0.1'])assert.equal(public4(ip),false,ip);});
test('creates a target, probes it and persists timestamped evidence',async t=>{let seen;const b=await fixture(t,async u=>{seen=u;return{outcome:'up',statusCode:204,latencyMs:8,tlsValidTo:null,tlsDaysRemaining:null,checkedAt:new Date().toISOString(),durationMs:9,errorCode:null};}),r=await fetch(b+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify({name:'Homepage',url:'https://example.com/health',intervalSeconds:60})});assert.equal(r.status,201);const x=(await r.json()).data,run=await fetch(b+'/v1/checks/run',{method:'POST',headers:h(A),body:JSON.stringify({targetId:x.id})}),c=(await run.json()).data;assert.equal(run.status,200);assert.equal(seen,x.url);assert.equal(c.outcome,'up');assert.equal(c.statusCode,204);const hist=await fetch(b+'/v1/checks?targetId='+x.id,{headers:h(A)});assert.equal((await hist.json()).data.length,1);});
test('tenant isolation prevents cross-tenant discovery and execution',async t=>{const b=await fixture(t),r=await fetch(b+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify({name:'private',url:'https://example.com'})}),id=(await r.json()).data.id,list=await fetch(b+'/v1/targets',{headers:h(B)});assert.deepEqual((await list.json()).data,[]);const denied=await fetch(b+'/v1/checks/run',{method:'POST',headers:h(B),body:JSON.stringify({targetId:id})});assert.equal(denied.status,404);});
test('rejects bad intervals and duplicate targets',async t=>{const b=await fixture(t),p={name:'test',url:'https://example.com',intervalSeconds:5};assert.equal((await fetch(b+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify(p)})).status,400);p.intervalSeconds=60;assert.equal((await fetch(b+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify(p)})).status,201);assert.equal((await fetch(b+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify(p)})).status,409);});

test('target registry and append-only check evidence survive a service restart',async t=>{
  const state=await fs.mkdtemp(path.join(os.tmpdir(),'hfmon-restart-'));
  const probe=async()=>({outcome:'up',statusCode:200,latencyMs:7,tlsValidTo:null,tlsDaysRemaining:null,checkedAt:new Date().toISOString(),durationMs:7,errorCode:null});
  const first=createMonitorService({stateDir:state,apiKeys:'a:'+A,probe,schedule:false}),s1=first.createServer();
  await new Promise(r=>s1.listen(0,'127.0.0.1',r));
  const base1='http://127.0.0.1:'+s1.address().port;
  const created=await fetch(base1+'/v1/targets',{method:'POST',headers:h(A),body:JSON.stringify({name:'Persistent target',url:'https://example.org'})});
  const target=(await created.json()).data;
  const run=await fetch(base1+'/v1/checks/run',{method:'POST',headers:h(A),body:JSON.stringify({targetId:target.id})});
  assert.equal(run.status,200);
  await new Promise(r=>s1.close(r));
  const second=createMonitorService({stateDir:state,apiKeys:'a:'+A,probe,schedule:false}),s2=second.createServer();
  await new Promise(r=>s2.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>s2.close(r));await fs.rm(state,{recursive:true,force:true});});
  const base2='http://127.0.0.1:'+s2.address().port;
  const targets=await fetch(base2+'/v1/targets',{headers:h(A)}),history=await fetch(base2+'/v1/checks?targetId='+target.id,{headers:h(A)});
  assert.equal((await targets.json()).data[0].id,target.id);
  assert.equal((await history.json()).data.length,1);
});

test('probe dispatch has a hard five-check concurrency ceiling',async t=>{
  const state=await fs.mkdtemp(path.join(os.tmpdir(),'hfmon-pool-'));
  let release;const gate=new Promise(r=>{release=r;});
  const svc=createMonitorService({stateDir:state,apiKeys:'a:'+A,schedule:false,probe:async()=>{await gate;return{outcome:'up',statusCode:200,latencyMs:1,checkedAt:new Date().toISOString()};}});
  const tasks=Array.from({length:6},(_,i)=>({id:'target-'+i,name:'target '+i,url:'https://example.com'}));
  const pending=tasks.map(x=>svc.check('a',x));
  release();const results=await Promise.all(pending);
  assert.equal(results.filter(Boolean).length,5);
  await fs.rm(state,{recursive:true,force:true});
});


test('strict local-only mode disables public reliability probes', () => {
  const previous = process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
  process.env.HF_EGRESS_STRICT_LOCAL_ONLY = 'true';
  try {
    assert.throws(() => validateUrl('https://example.com/health'), error =>
      error.code === 'strict_local_only_remote_monitoring_denied');
  } finally {
    if (previous === undefined) delete process.env.HF_EGRESS_STRICT_LOCAL_ONLY;
    else process.env.HF_EGRESS_STRICT_LOCAL_ONLY = previous;
  }
});
