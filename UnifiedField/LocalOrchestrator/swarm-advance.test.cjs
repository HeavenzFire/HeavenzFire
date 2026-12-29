'use strict';
// Probe failures are fenced by the generation returned from acquire(); stale completions cannot reopen or close a newer generation.
// Final compound proof regression rerun.
// Final compound proof rerun marker.
const test=require('node:test'); const assert=require('node:assert/strict');
const {validateRoleParity,negotiateRoute,createCircuitBreaker,executeWithFailover,isPublicOnlineHost,resolvePublicOnlineEndpoint,createPinnedHttpsRequestOptions,dispatchPinnedHttpsRequest}=require('./swarm-advance.cjs');
const ids=['architect','planner','researcher','requirements','designer','builder','integrator','test-engineer','security-reviewer','adversarial-verifier','reliability-engineer','performance-analyst','documentation','evidence-auditor','release-manager','synthesis'];
const roles=ids.map((id,i)=>({id,dependsOn:i===0?[]:[ids[i-1]]}));
const providers=[
{id:'remote-fast',mode:'online',endpoint:'https://inference.example.com/v1',healthy:true,latencyMs:8,active:0,capacity:8},
{id:'local-a',mode:'offline',endpoint:'http://127.0.0.1:11434',healthy:true,latencyMs:40,active:1,capacity:4},
{id:'local-b',mode:'offline',endpoint:'http://127.0.0.1:11435',healthy:true,latencyMs:20,active:0,capacity:2}
];
test('16-role parity checks identities and dependency DAG',()=>{assert.deepEqual(validateRoleParity(roles,roles),{ok:true,code:'ROLE_PARITY_VERIFIED',roles:16});assert.equal(validateRoleParity(roles.slice(1),roles).code,'ROLE_COUNT_MISMATCH');const drift=roles.map(r=>({...r,dependsOn:[...r.dependsOn]}));drift[3].dependsOn=['architect'];assert.equal(validateRoleParity(drift,roles).code,'ROLE_DEPENDENCY_DRIFT');const cycle=roles.map(r=>({...r,dependsOn:[...r.dependsOn]}));cycle[0].dependsOn=['synthesis'];assert.equal(validateRoleParity(cycle,cycle).code,'ROLE_DAG_INVALID');});
test('offline route wins even when online latency is lower',()=>{const r=negotiateRoute({task:{sensitivity:'public',externalDataAllowed:true},providers,policy:{allowOnline:true,humanApproved:true}});assert.equal(r.selected,'local-b');assert.deepEqual(r.orderedCandidates,['local-b','local-a','remote-fast']);});
test('online route requires explicit approval and public-data clearance',()=>{const r=negotiateRoute({task:{sensitivity:'private',externalDataAllowed:true},providers,policy:{allowOnline:true,humanApproved:true}});assert.deepEqual(r.orderedCandidates,['local-b','local-a']);});
test('unhealthy providers produce abstention',()=>{const r=negotiateRoute({task:{sensitivity:'public',externalDataAllowed:true},providers:providers.map(p=>({...p,healthy:false})),policy:{}});assert.equal(r.code,'NO_ELIGIBLE_ROUTE');});
test('breaker permits one half-open probe and resets on success',()=>{let now=100;const b=createCircuitBreaker({failureThreshold:2,cooldownMs:50,now:()=>now});b.recordFailure();b.recordFailure();assert.equal(b.snapshot().state,'OPEN');assert.equal(b.acquire().allowed,false);now+=51;assert.deepEqual(b.acquire(),{allowed:true,probe:true,generation:1});assert.equal(b.acquire().allowed,false);b.recordSuccess({probe:true,generation:1});assert.equal(b.snapshot().state,'CLOSED');});
test('failover advances only on retryable failures',async()=>{const calls=[];const r=await executeWithFailover({routes:[{id:'local'},{id:'approved-online'}],invoke:async route=>{calls.push(route.id);if(route.id==='local')throw Object.assign(new Error('offline_timeout'),{retryable:true});return {ok:true,value:'accepted'};}});assert.deepEqual(calls,['local','approved-online']);assert.equal(r.ok,true);assert.equal(r.route,'approved-online');assert.equal(r.attempts.length,1);});
test('policy denial stops without dispatching a second route',async()=>{const calls=[];const r=await executeWithFailover({routes:[{id:'first'},{id:'second'}],invoke:async route=>{calls.push(route.id);throw new Error('policy_denied');}});assert.deepEqual(calls,['first']);assert.equal(r.code,'ALL_ROUTES_FAILED');});
test('failed half-open probe restarts cooldown before another probe',()=>{let now=100;const b=createCircuitBreaker({failureThreshold:1,cooldownMs:10,now:()=>now});b.recordFailure();now+=11;const probe=b.acquire();assert.deepEqual(probe,{allowed:true,probe:true,generation:1});b.recordFailure({probe:true,generation:probe.generation});assert.equal(b.snapshot().state,'OPEN');assert.equal(b.snapshot().openedAt,111);assert.equal(b.acquire().allowed,false);now+=11;assert.deepEqual(b.acquire(),{allowed:true,probe:true,generation:2});});
test('offline providers are restricted to loopback and reject URL credentials or routing suffixes', () => {
  const unsafe = [
    { ...providers[1], id: 'public-http', endpoint: 'http://192.0.2.10:11434' },
    { ...providers[1], id: 'credential-url', endpoint: 'http://user:pass@127.0.0.1:11434' },
    { ...providers[1], id: 'query-url', endpoint: 'http://127.0.0.1:11434?token=secret' },
    { ...providers[1], id: 'fragment-url', endpoint: 'http://127.0.0.1:11434#route' }
  ];
  const result = negotiateRoute({ task: { sensitivity: 'private' }, providers: unsafe });
  assert.equal(result.code, 'NO_ELIGIBLE_ROUTE');
  assert.deepEqual(result.candidates, []);
});
test('online providers require HTTPS plus explicit approval and public-data clearance', () => {
  const remoteHttp = { ...providers[0], endpoint: 'http://inference.example/v1' };
  const remoteWithCredentials = { ...providers[0], endpoint: 'https://user:pass@inference.example/v1' };
  const policy = { allowOnline: true, humanApproved: true };
  const publicTask = { sensitivity: 'public', externalDataAllowed: true };
  assert.equal(negotiateRoute({ task: publicTask, providers: [remoteHttp], policy }).code, 'NO_ELIGIBLE_ROUTE');
  assert.equal(negotiateRoute({ task: publicTask, providers: [remoteWithCredentials], policy }).code, 'NO_ELIGIBLE_ROUTE');
  assert.equal(negotiateRoute({ task: publicTask, providers: [providers[0]], policy: { allowOnline: true } }).code, 'NO_ELIGIBLE_ROUTE');
  assert.equal(negotiateRoute({ task: { sensitivity: 'private', externalDataAllowed: true }, providers: [providers[0]], policy }).code, 'NO_ELIGIBLE_ROUTE');
  const approved = negotiateRoute({ task: publicTask, providers: [providers[0]], policy });
  assert.equal(approved.ok, true);
  assert.equal(approved.selected, 'remote-fast');
});
test('stale in-flight completions cannot mutate a newer breaker generation',()=> {
  let now=100;
  const b=createCircuitBreaker({failureThreshold:1,cooldownMs:10,now:()=>now});
  const first=b.acquire();
  assert.equal(first.generation,0);
  b.recordFailure({generation:first.generation});
  assert.equal(b.snapshot().state,'OPEN');
  const afterOpen=b.recordSuccess({generation:first.generation});
  assert.equal(afterOpen.state,'OPEN');
  assert.equal(afterOpen.failures,1);
  now+=11;
  const probe=b.acquire();
  assert.equal(probe.probe,true);
  assert.equal(probe.generation,1);
  b.recordFailure({probe:true,generation:probe.generation});
  assert.equal(b.snapshot().state,'OPEN');
  const staleProbeSuccess=b.recordSuccess({probe:true,generation:probe.generation});
  assert.equal(staleProbeSuccess.state,'OPEN');
  assert.equal(staleProbeSuccess.probeInFlight,false);
  assert.equal(b.acquire().allowed,false);
  now+=11;
  const nextProbe=b.acquire();
  assert.equal(nextProbe.allowed,true);
  assert.equal(nextProbe.probe,true);
  assert.equal(nextProbe.generation,2);
  b.recordSuccess({probe:true,generation:nextProbe.generation});
  assert.equal(b.snapshot().state,'CLOSED');
  assert.equal(b.snapshot().failures,0);
});
test('side-effecting failover rejects retries without an idempotency key before dispatch',async()=>{let calls=0;const r=await executeWithFailover({routes:[{id:'one'},{id:'two'}],sideEffecting:true,invoke:async()=>{calls++;return {ok:true};}});assert.equal(r.code,'IDEMPOTENCY_KEY_REQUIRED');assert.deepEqual(r.attempts,[]);assert.equal(calls,0);});
test('side-effecting retries propagate one stable idempotency key and attempt numbers',async()=>{const seen=[];const r=await executeWithFailover({routes:[{id:'one'},{id:'two'}],sideEffecting:true,idempotencyKey:'task-42-operation-7',invoke:async(route,context)=>{seen.push({route:route.id,...context});if(route.id==='one')throw Object.assign(new Error('temporary'),{retryable:true});return {ok:true};}});assert.equal(r.ok,true);assert.deepEqual(seen,[{route:'one',attempt:1,idempotencyKey:'task-42-operation-7'},{route:'two',attempt:2,idempotencyKey:'task-42-operation-7'}]);});
test('side-effecting single-attempt execution does not require retry idempotency',async()=>{const r=await executeWithFailover({routes:[{id:'one'}],maxAttempts:1,sideEffecting:true,invoke:async()=>({ok:true})});assert.equal(r.ok,true);});
test('online endpoints reject loopback, private, link-local, and metadata destinations', () => {
  const blocked = [
    'https://localhost/v1',
    'https://worker.local/v1',
    'https://service.internal/v1',
    'https://inference.test/v1',
    'https://inference.example/v1',
    'https://inference.invalid/v1',
    'https://inference.onion/v1',
    'https://printer/v1',
    'https://127.0.0.1/v1',
    'https://10.1.2.3/v1',
    'https://172.20.1.4/v1',
    'https://192.168.1.5/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://100.64.0.1/v1',
    'https://[::1]/v1',
    'https://[fd00::1]/v1'
  ];
  for (const endpoint of blocked) {
    assert.equal(negotiateRoute({ task: { sensitivity: 'public', externalDataAllowed: true }, providers: [{ ...providers[0], endpoint }], policy: { allowOnline: true, humanApproved: true } }).code, 'NO_ELIGIBLE_ROUTE', endpoint);
  }
});
test('online endpoints reject additional IANA special-use IPv4 ranges', () => {
  const blocked = [
    'https://192.31.196.1/v1',
    'https://192.52.193.1/v1',
    'https://192.175.48.1/v1'
  ];
  for (const endpoint of blocked) {
    assert.equal(negotiateRoute({ task: { sensitivity: 'public', externalDataAllowed: true }, providers: [{ ...providers[0], endpoint }], policy: { allowOnline: true, humanApproved: true } }).code, 'NO_ELIGIBLE_ROUTE', endpoint);
  }
});
test('online endpoint host classifier accepts public DNS and public IPv4 literals', () => {
  assert.equal(isPublicOnlineHost('inference.example.com'), true);
  assert.equal(isPublicOnlineHost('inference.example'), false);
  assert.equal(isPublicOnlineHost('printer'), false);
  assert.equal(isPublicOnlineHost('inference.test'), false);
  assert.equal(isPublicOnlineHost('inference.home.arpa'), false);
  assert.equal(isPublicOnlineHost('8.8.8.8'), true);
  assert.equal(isPublicOnlineHost('localhost'), false);
  assert.equal(isPublicOnlineHost('metadata.google.internal'), false);
});

test('online endpoint URL parsing rejects legacy and alternate IPv4 encodings', () => {
  // WHATWG URL parsing canonicalizes these forms to private/loopback IPv4
  // literals. The policy must evaluate the canonical hostname, not the
  // attacker-supplied spelling.
  const blocked = [
    'https://2130706433/v1',
    'https://0177.0.0.1/v1',
    'https://0x7f000001/v1',
    'https://127.1/v1',
    'https://0x7f.1/v1',
    'https://0300.0250.1.1/v1',
    'https://0xc0a80101/v1'
  ];
  for (const endpoint of blocked) {
    const result = negotiateRoute({
      task: { sensitivity: 'public', externalDataAllowed: true },
      providers: [{ ...providers[0], endpoint }],
      policy: { allowOnline: true, humanApproved: true }
    });
    assert.equal(result.code, 'NO_ELIGIBLE_ROUTE', endpoint);
    assert.deepEqual(result.candidates, []);
  }
});

test('online host classifier rejects the full reserved IPv4 boundary set', () => {
  const blocked = [
    '0.1.2.3',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.254',
    '127.255.255.254',
    '169.254.1.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.1',
    '192.0.2.1',
    '192.31.196.1',
    '192.52.193.1',
    '192.88.99.1',
    '192.168.0.1',
    '192.175.48.1',
    '198.18.0.1',
    '198.19.255.254',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.254',
    '240.0.0.1',
    '255.255.255.255'
  ];
  for (const host of blocked) assert.equal(isPublicOnlineHost(host), false, host);
});

test('online host classifier preserves representative globally routable IPv4 addresses', () => {
  for (const host of ['1.1.1.1', '8.8.8.8', '9.9.9.9', '93.184.216.34', '208.67.222.222']) {
    assert.equal(isPublicOnlineHost(host), true, host);
  }
});

test('online host classifier rejects IPv6 literals including mapped and scoped forms', () => {
  for (const host of ['::1', '::', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '2001:db8::1', 'fe80::1%eth0']) {
    assert.equal(isPublicOnlineHost(host), false, host);
  }
});

test('DNS guard rejects a hostname when any resolved answer is private or non-IPv4', async () => {
  const provider = { ...providers[0], endpoint:'https://inference.example.com/v1' };
  for (const records of [
    [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}],
    [{address:'8.8.8.8',family:4},{address:'::1',family:6}],
    [{address:'169.254.169.254',family:4}],
    []
  ]) {
    const result = await resolvePublicOnlineEndpoint(provider, { lookup:async()=>records });
    assert.equal(result.ok, false);
    assert.deepEqual(result.addresses, []);
  }
});
test('DNS guard rejects resolution errors and unsafe provider policy before lookup', async () => {
  let calls=0;
  const lookup=async()=>{calls++;throw new Error('resolver detail must not escape');};
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  assert.equal((await resolvePublicOnlineEndpoint(provider,{lookup})).code,'DNS_RESOLUTION_FAILED');
  assert.equal((await resolvePublicOnlineEndpoint({...provider,endpoint:'http://inference.example.com/v1'},{lookup})).code,'UNSAFE_ONLINE_ENDPOINT');
  assert.equal(calls,1);
});
test('DNS guard returns only validated public addresses and pins the hostname lookup', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const result=await resolvePublicOnlineEndpoint(provider,{lookup:async(host,options)=>{
    assert.equal(host,'inference.example.com');
    assert.deepEqual(options,{all:true,verbatim:true});
    return [{address:'8.8.8.8',family:4},{address:'1.1.1.1',family:4},{address:'8.8.8.8',family:4}];
  }});
  assert.equal(result.ok,true);
  assert.deepEqual(result.addresses,[{address:'8.8.8.8',family:4},{address:'1.1.1.1',family:4}]);
  const first=await new Promise((resolve,reject)=>result.lookup('inference.example.com',{},(err,address,family)=>err?reject(err):resolve({address,family})));
  const second=await new Promise((resolve,reject)=>result.lookup('inference.example.com',{},(err,address,family)=>err?reject(err):resolve({address,family})));
  assert.deepEqual(first,{address:'8.8.8.8',family:4});
  assert.deepEqual(second,{address:'1.1.1.1',family:4});
  const all=await new Promise((resolve,reject)=>result.lookup('inference.example.com',{all:true},(err,records)=>err?reject(err):resolve(records)));
  assert.deepEqual(all,result.addresses);
});
test('pinned DNS lookup refuses a different hostname instead of resolving it', async () => {
  const result=await resolvePublicOnlineEndpoint({...providers[0],endpoint:'https://inference.example.com/v1'},{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const error=await new Promise(resolve=>result.lookup('attacker.example.com',{},err=>resolve(err)));
  assert.equal(error.code,'ENOTFOUND');
});

test('pinned HTTPS options bind DNS lookup and TLS identity to the approved hostname', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com:8443/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=createPinnedHttpsRequestOptions(provider,resolution,{method:'POST',headers:{'content-type':'application/json'},timeoutMs:5000});
  assert.equal(result.ok,true);
  assert.equal(result.options.protocol,'https:');
  assert.equal(result.options.hostname,'inference.example.com');
  assert.equal(result.options.servername,'inference.example.com');
  assert.equal(result.options.port,8443);
  assert.equal(result.options.path,'/v1');
  assert.equal(result.options.lookup,resolution.lookup);
  assert.equal(result.options.rejectUnauthorized,true);
  assert.equal(result.options.agent,false);
  assert.equal(result.options.timeout,5000);
  assert.equal(result.options.method,'POST');
});
test('pinned HTTPS options reject DNS identity drift and invalid transport settings', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  assert.equal(createPinnedHttpsRequestOptions(provider,{...resolution,hostname:'attacker.example.com'}).code,'PINNED_HTTPS_INPUT_REJECTED');
  assert.equal(createPinnedHttpsRequestOptions(provider,resolution,{timeoutMs:0}).code,'PINNED_HTTPS_OPTIONS_INVALID');
  assert.equal(createPinnedHttpsRequestOptions({...provider,endpoint:'http://inference.example.com/v1'},resolution).code,'PINNED_HTTPS_INPUT_REJECTED');
});

test('pinned HTTPS options reject caller-forged DNS resolution objects', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const forged={...resolution,lookup:(hostname,options,callback)=>callback(null,'127.0.0.1',4)};
  assert.equal(createPinnedHttpsRequestOptions(provider,forged).code,'PINNED_HTTPS_INPUT_REJECTED');
  assert.equal(Object.isFrozen(resolution),true);
  assert.equal(Object.isFrozen(resolution.addresses),true);
  assert.equal(Object.isFrozen(resolution.addresses[0]),true);
});

test('pinned HTTPS header snapshot rejects accessors without invoking them', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let getterCalls=0;
  const accessorHeaders={};
  Object.defineProperty(accessorHeaders,'x-policy',{enumerable:true,get(){getterCalls++;return 'safe';}});
  const accessorResult=createPinnedHttpsRequestOptions(provider,resolution,{headers:accessorHeaders});
  assert.equal(accessorResult.code,'PINNED_HTTPS_OPTIONS_INVALID');
  assert.equal(getterCalls,0);
  const malformed=[
    {'X-Test':'safe','x-test':'duplicate'},
    {'bad name':'value'},
    {'x-test':'line\nbreak'},
    Object.defineProperty({},'x-test',{enumerable:false,value:'hidden'})
  ];
  for(const headers of malformed) assert.equal(createPinnedHttpsRequestOptions(provider,resolution,{headers}).code,'PINNED_HTTPS_OPTIONS_INVALID');
  const valid=createPinnedHttpsRequestOptions(provider,resolution,{headers:{'Content-Type':'application/json','X-Count':2}});
  assert.equal(valid.ok,true);
  assert.equal(Object.getPrototypeOf(valid.options.headers),null);
  assert.deepEqual({...valid.options.headers},{'Content-Type':'application/json','X-Count':'2'});
  assert.equal(Object.isFrozen(valid.options.headers),true);
});
test('pinned HTTPS request options and headers are immutable after validation', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=createPinnedHttpsRequestOptions(provider,resolution,{headers:{'content-type':'application/json'}});
  assert.equal(result.ok,true);
  assert.equal(Object.isFrozen(result),true);
  assert.equal(Object.isFrozen(result.options),true);
  assert.equal(Object.isFrozen(result.options.headers),true);
  assert.throws(()=>{ result.options.hostname='attacker.example.com'; },TypeError);
  assert.throws(()=>{ result.options.servername='attacker.example.com'; },TypeError);
  assert.throws(()=>{ result.options.lookup=()=>{}; },TypeError);
  assert.throws(()=>{ result.options.rejectUnauthorized=false; },TypeError);
  assert.throws(()=>{ result.options.headers.host='attacker.example.com'; },TypeError);
  assert.equal(createPinnedHttpsRequestOptions(provider,resolution,{headers:{'x-test':['mutable']}}).code,'PINNED_HTTPS_OPTIONS_INVALID');
});

test('pinned HTTPS options reject Host and :authority header overrides', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const headers of [
    { Host:'attacker.example.com' },
    { host:'attacker.example.com' },
    { ':authority':'attacker.example.com' }
  ]) {
    assert.equal(createPinnedHttpsRequestOptions(provider,resolution,{headers}).code,'PINNED_HTTPS_OPTIONS_INVALID');
  }
  const accepted=createPinnedHttpsRequestOptions(provider,resolution,{headers:{'content-type':'application/json'}});
  assert.equal(accepted.ok,true);
  assert.deepEqual({...accepted.options.headers},{'content-type':'application/json'});
});

test('actual HTTPS dispatch uses only the validated pinned lookup and preserves TLS hostname', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com:8443/v1/chat'};
  let requestOptions, written, ended=false, timeout;
  const fakeHttps={request(options,callback) {
    requestOptions=options;
    const req=new EventEmitter();
    req.setTimeout=(ms,fn)=>{timeout={ms,fn};};
    req.write=value=>{written=value;};
    req.end=()=>{
      ended=true;
      const response=new EventEmitter();
      response.statusCode=200;
      response.complete=true;
      response.headers={'content-type':'application/json'};
      callback(response);
      queueMicrotask(()=>{response.emit('data',Buffer.from('{"ok":true}'));response.emit('end');});
    };
    req.destroy=()=>{};
    return req;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{method:'POST',headers:{'content-type':'application/json'},body:'{"prompt":"safe"}',timeoutMs:2500,httpsClient:fakeHttps});
  assert.equal(result.ok,true);
  assert.equal(result.statusCode,200);
  assert.equal(result.body,'{"ok":true}');
  assert.equal(requestOptions.lookup,resolution.lookup);
  assert.equal(requestOptions.hostname,'inference.example.com');
  assert.equal(requestOptions.servername,'inference.example.com');
  assert.equal(requestOptions.rejectUnauthorized,true);
  assert.equal(requestOptions.agent,false);
  assert.equal(timeout.ms,2500);
  assert.equal(written,'{"prompt":"safe"}');
  assert.equal(ended,true);
});
test('actual HTTPS dispatch refuses forged DNS proofs before opening a socket', async () => {
  let calls=0;
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const forged={...resolution,lookup:(host,options,callback)=>callback(null,'127.0.0.1',4)};
  const result=await dispatchPinnedHttpsRequest(provider,forged,{httpsClient:{request(){calls++;throw new Error('must not connect');}}});
  assert.equal(result.code,'PINNED_HTTPS_INPUT_REJECTED');
  assert.equal(calls,0);
});
test('actual HTTPS dispatch fails closed on oversized response bodies', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const fakeHttps={request(options,callback) {
    const req=new EventEmitter(); req.setTimeout=()=>{}; req.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.destroy=()=>{};
      callback(response); queueMicrotask(()=>response.emit('data',Buffer.from('12345')));
    }; req.destroy=()=>{}; return req;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps,maxResponseBytes:4});
  assert.equal(result.code,'PINNED_HTTPS_RESPONSE_TOO_LARGE');
});

test('pinned HTTPS dispatch settles fail-closed when the response is aborted', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  let request;
  const fakeHttps={request(options,callback) {
    request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.complete=false;
      response.destroy=()=>{}; callback(response);
      queueMicrotask(()=>response.emit('aborted'));
    };
    request.destroy=()=>{};
    return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_ABORTED',statusCode:200});
});

test('pinned HTTPS dispatch settles fail-closed when the response closes before completion', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.complete=false;
      response.destroy=()=>{}; callback(response);
      queueMicrotask(()=>response.emit('close'));
    };
    request.destroy=()=>{};
    return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_CLOSED_EARLY',statusCode:200});
});


test('pinned HTTPS dispatch rejects oversized string and binary request bodies before connecting', async () => {
  let calls=0;
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const httpsClient={request(){calls++;throw new Error('must not connect');}};
  for (const body of ['12345',Buffer.from('12345')]) {
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{body,maxRequestBytes:4,httpsClient});
    assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_REQUEST_TOO_LARGE'});
  }
  assert.equal(calls,0);
});

test('pinned HTTPS dispatch accepts request bodies exactly at the configured byte limit', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const body of ['éé',Buffer.from([0,1,2,3])]) {
    let written;
    const fakeHttps={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=value=>{written=value;};
      request.end=()=>{const response=new EventEmitter();response.statusCode=200;response.complete=true;callback(response);queueMicrotask(()=>{response.emit('end');});};
      request.destroy=()=>{}; return request;
    }};
    const bytes=typeof body==='string'?Buffer.byteLength(body,'utf8'):body.length;
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{body,maxRequestBytes:bytes,httpsClient:fakeHttps});
    assert.equal(result.ok,true);
    assert.equal(written,body);
  }
});

test('pinned HTTPS request body limit rejects invalid and over-cap configurations', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const maxRequestBytes of [0,-1,1.5,16777217]) {
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{maxRequestBytes,httpsClient:{request(){throw new Error('must not connect');}}});
    assert.equal(result.code,'PINNED_HTTPS_TRANSPORT_INPUT_INVALID');
  }
});


test('pinned HTTPS dispatch rejects conflicting request framing before connecting', async () => {
  let calls=0;
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const httpsClient={request(){calls++;throw new Error('must not connect');}};
  const cases=[
    {body:'hello',headers:{'content-length':'4'}},
    {body:'hello',headers:{'Content-Length':'05'}},
    {body:'hello',headers:{'transfer-encoding':'chunked'}},
    {body:undefined,headers:{'content-length':'1'}},
    {body:undefined,headers:{'transfer-encoding':'chunked'}}
  ];
  for (const input of cases) {
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{...input,httpsClient});
    assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_REQUEST_FRAMING_INVALID'});
  }
  assert.equal(calls,0);
});

test('pinned HTTPS dispatch accepts exact content length and empty framing', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const input of [{body:'éé',headers:{'content-length':'4'}},{body:undefined,headers:{'content-length':'0'}}]) {
    let written;
    const fakeHttps={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=value=>{written=value;};
      request.end=()=>{const response=new EventEmitter();response.statusCode=200;response.complete=true;callback(response);queueMicrotask(()=>response.emit('end'));};
      request.destroy=()=>{}; return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{...input,httpsClient:fakeHttps});
    assert.equal(result.ok,true);
    if(input.body!==undefined) assert.equal(written,input.body);
  }
});


test('pinned HTTPS dispatch rejects an end event for an incomplete response', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.complete=false;
      response.headers={}; callback(response);
      queueMicrotask(()=>response.emit('end'));
    };
    request.destroy=()=>{}; return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_INCOMPLETE',statusCode:200});
});

test('pinned HTTPS dispatch destroys response and request when end reports an incomplete response', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false;
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter();
      response.statusCode=503;
      response.complete=false;
      response.headers={};
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      queueMicrotask(()=>{
        response.emit('end');
        response.emit('data',Buffer.from('late bytes'));
        response.emit('close');
      });
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_INCOMPLETE',statusCode:503});
  assert.equal(responseDestroyed,true);
  assert.equal(requestDestroyed,true);
});

test('pinned HTTPS dispatch enforces exact response Content-Length bytes', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const scenario of [
    {headers:{'content-length':'4'},body:'test',expected:'PINNED_HTTPS_RESPONSE_RECEIVED'},
    {headers:{'content-length':'5'},body:'test',expected:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID'},
    {headers:{'content-length':'04'},body:'test',expected:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID'}
  ]) {
    let requestDestroyed=false, responseDestroyed=false;
    const fakeHttps={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
      request.destroy=()=>{requestDestroyed=true;};
      request.end=()=>{
        const response=new EventEmitter(); response.statusCode=200; response.complete=true;
        response.headers=scenario.headers;
        response.destroy=()=>{responseDestroyed=true;};
        callback(response);
        queueMicrotask(()=>{response.emit('data',Buffer.from(scenario.body));response.emit('end');});
      };
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
    assert.equal(result.code,scenario.expected);
    assert.equal(responseDestroyed,scenario.expected !== 'PINNED_HTTPS_RESPONSE_RECEIVED');
    assert.equal(requestDestroyed,scenario.expected !== 'PINNED_HTTPS_RESPONSE_RECEIVED');
  }
});


test('pinned HTTPS dispatch rejects redirects without following Location targets', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const statusCode of [300,301,302,303,305,307,308]) {
    let requestCount=0, requestDestroyed=false, responseDestroyed=false, dataListeners=-1;
    const fakeHttps={request(options,callback) {
      requestCount++;
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
      request.end=()=>{
        const response=new EventEmitter(); response.statusCode=statusCode; response.complete=false;
        response.headers={location:'https://redirect-target.example/collect'};
        response.destroy=()=>{responseDestroyed=true;};
        callback(response);
        dataListeners=response.listenerCount('data');
        queueMicrotask(()=>response.emit('data',Buffer.from('untrusted redirect body')));
      };
      request.destroy=()=>{requestDestroyed=true;}; return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
    assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_REDIRECT_REJECTED',statusCode});
    assert.equal(requestCount,1);
    assert.equal(responseDestroyed,true);
    assert.equal(requestDestroyed,true);
    assert.equal(dataListeners,0);
  }
});

test('pinned HTTPS dispatch preserves non-redirect 304 responses', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=304; response.complete=true;
      response.headers={}; callback(response); queueMicrotask(()=>response.emit('end'));
    };
    request.destroy=()=>{}; return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.equal(result.ok,true); assert.equal(result.statusCode,304);
});

test('pinned HTTPS dispatch rejects response bytes on 205 Reset Content', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=205; response.complete=false; response.headers={};
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      queueMicrotask(()=>response.emit('data',Buffer.from('unexpected')));
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_UNEXPECTED_RESPONSE_BODY',statusCode:205});
  assert.equal(responseDestroyed,true);
  assert.equal(requestDestroyed,true);
});


test('pinned HTTPS dispatch enforces empty Content-Length framing on 205 Reset Content', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const scenario of [
    {headers:{'content-length':'0'},expected:{ok:true,code:'PINNED_HTTPS_RESPONSE_RECEIVED',statusCode:205,headers:{'content-length':'0'},body:''}},
    {headers:{'content-length':'5'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID',statusCode:205}},
    {headers:{'content-length':'00'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID',statusCode:205}}
  ]) {
    const fakeHttps={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
      request.destroy=()=>{};
      request.end=()=>{
        const response=new EventEmitter(); response.statusCode=205; response.complete=true;
        response.headers=scenario.headers; callback(response);
        queueMicrotask(()=>response.emit('end'));
      };
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
    assert.deepEqual({...result,headers:result.headers===undefined?undefined:{...result.headers}},{...scenario.expected,headers:scenario.expected.headers===undefined?undefined:{...scenario.expected.headers}});
  }
});


test('pinned HTTPS dispatch rejects forbidden 204 response framing', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const scenario of [
    {headers:{},expected:{ok:true,code:'PINNED_HTTPS_RESPONSE_RECEIVED',statusCode:204,headers:{},body:''}},
    {headers:{'content-length':'0'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID',statusCode:204}},
    {headers:{'content-length':'5'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID',statusCode:204}},
    {headers:{'transfer-encoding':'chunked'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID',statusCode:204}},
    {headers:{'content-length':'0','transfer-encoding':'chunked'},expected:{ok:false,code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID',statusCode:204}}
  ]) {
    const fakeHttps={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
      request.destroy=()=>{};
      request.end=()=>{
        const response=new EventEmitter(); response.statusCode=204; response.complete=true;
        response.headers=scenario.headers; callback(response);
        queueMicrotask(()=>response.emit('end'));
      };
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
    assert.deepEqual({...result,headers:result.headers===undefined?undefined:{...result.headers}}, {...scenario.expected,headers:scenario.expected.headers===undefined?undefined:{...scenario.expected.headers}});
  }
});


test('pinned HTTPS dispatch rejects ambiguous response framing before consuming bytes', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const scenario of [
    {statusCode:200,headers:{'content-length':'4','transfer-encoding':'chunked'},code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID'},
    {statusCode:205,headers:{'content-length':'0','transfer-encoding':'chunked'},code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID'},
    {statusCode:204,headers:{'content-length':'0'},code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID'},
    {statusCode:204,headers:{'transfer-encoding':'chunked'},code:'PINNED_HTTPS_RESPONSE_FRAMING_INVALID'},
    {statusCode:205,headers:{'content-length':'01'},code:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID'}
  ]) {
    let requestDestroyed=false, responseDestroyed=false, dataListeners=0;
    const httpsClient={request(options,callback) {
      const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
      request.destroy=()=>{requestDestroyed=true;};
      request.end=()=>{
        const response=new EventEmitter(); response.statusCode=scenario.statusCode;
        response.complete=false; response.headers=scenario.headers;
        response.destroy=()=>{responseDestroyed=true;};
        callback(response);
        dataListeners=response.listenerCount('data');
        queueMicrotask(()=>response.emit('data',Buffer.from('must-not-be-consumed')));
      };
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
    assert.deepEqual(result,{ok:false,code:scenario.code,statusCode:scenario.statusCode});
    assert.equal(responseDestroyed,true);
    assert.equal(requestDestroyed,true);
    assert.equal(dataListeners,0);
  }
});

test('pinned HTTPS dispatch accepts an empty chunked 205 response', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const httpsClient={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=205; response.complete=true;
      response.headers={'transfer-encoding':'chunked'};
      callback(response); queueMicrotask(()=>response.emit('end'));
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual({...result,headers:{...result.headers}},{ok:true,code:'PINNED_HTTPS_RESPONSE_RECEIVED',statusCode:205,headers:{'transfer-encoding':'chunked'},body:''});
});

test('pinned HTTPS dispatch settles when a complete response closes without end', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const httpsClient={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.complete=true;
      response.headers={}; response.destroy=()=>{};
      callback(response);
      queueMicrotask(()=>response.emit('close'));
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_CLOSED_BEFORE_END',statusCode:200});
});


test('pinned HTTPS dispatch rejects invalid Content-Length at headers before consuming bytes', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  for (const contentLength of ['5, 5', '+5', '05', '5 ', '-1', '9007199254740992']) {
    let requestDestroyed=false, responseDestroyed=false;
    let response;
    const httpsClient={request(options,callback) {
      const request=new EventEmitter();
      request.setTimeout=()=>{};
      request.write=()=>{};
      request.destroy=()=>{requestDestroyed=true;};
      request.end=()=>queueMicrotask(()=>{
        response=new EventEmitter();
        response.statusCode=200;
        response.headers={'content-length':contentLength};
        response.complete=false;
        response.destroy=()=>{responseDestroyed=true;};
        callback(response);
      });
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
    assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_LENGTH_INVALID',statusCode:200},contentLength);
    assert.equal(response.listenerCount('data'),0,contentLength);
    assert.equal(responseDestroyed,true,contentLength);
    assert.equal(requestDestroyed,true,contentLength);
  }
});

test('pinned HTTPS dispatch rejects an oversized declared body at headers', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false, response;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>queueMicrotask(()=>{
      response=new EventEmitter();
      response.statusCode=200;
      response.headers={'content-length':'5'};
      response.complete=false;
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
    });
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient,maxResponseBytes:4});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_TOO_LARGE',statusCode:200});
  assert.equal(response.listenerCount('data'),0);
  assert.equal(responseDestroyed,true);
  assert.equal(requestDestroyed,true);
});

test('pinned HTTPS dispatch rejects protocol upgrades and destroys the detached socket', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false, socketDestroyed=false;
  const httpsClient={request() {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=101;
      response.destroy=()=>{responseDestroyed=true;};
      const socket={destroy:()=>{socketDestroyed=true;}};
      queueMicrotask(()=>request.emit('upgrade',response,socket,Buffer.alloc(0)));
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_PROTOCOL_UPGRADE_REJECTED',statusCode:101});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,true);
  assert.equal(socketDestroyed,true);
});

test('pinned HTTPS dispatch rejects CONNECT tunnels and destroys the detached socket', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false, socketDestroyed=false;
  const httpsClient={request(options) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200;
      response.destroy=()=>{responseDestroyed=true;};
      const socket={destroy:()=>{socketDestroyed=true;}};
      queueMicrotask(()=>request.emit('connect',response,socket,Buffer.alloc(0)));
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{method:'CONNECT',httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_CONNECT_REJECTED',statusCode:200});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,true);
  assert.equal(socketDestroyed,true);
});


test('pinned HTTPS dispatch aborts before opening a request when the signal is already aborted', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const controller=new AbortController(); controller.abort();
  let requestCalls=0;
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{signal:controller.signal,httpsClient:{request(){requestCalls++;throw new Error('must not connect');}}});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_ABORTED'});
  assert.equal(requestCalls,0);
});

test('pinned HTTPS dispatch aborts an in-flight request and destroys its response and request', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const controller=new AbortController();
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.headers={}; response.complete=false;
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
    };
    return request;
  }};
  const pending=dispatchPinnedHttpsRequest(provider,resolution,{signal:controller.signal,httpsClient});
  controller.abort();
  const result=await pending;
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_ABORTED'});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,true);
});

test('pinned HTTPS dispatch rejects malformed abort signals without connecting', async () => {
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestCalls=0;
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{signal:{aborted:false},httpsClient:{request(){requestCalls++;}}});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_ABORT_SIGNAL_INVALID'});
  assert.equal(requestCalls,0);
});

test('pinned HTTPS dispatch detaches abort listeners after success and ignores late aborts', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const listeners=new Set();
  const signal={
    aborted:false,
    addEventListener(type,listener){if(type==='abort')listeners.add(listener);},
    removeEventListener(type,listener){if(type==='abort')listeners.delete(listener);},
    abort(){this.aborted=true;for(const listener of [...listeners])listener();}
  };
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter(); request.setTimeout=()=>{}; request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter(); response.statusCode=200; response.headers={'content-length':'2'}; response.complete=true;
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      response.emit('data',Buffer.from('ok'));
      response.emit('end');
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{signal,httpsClient});
  assert.deepEqual({...result,headers:{...result.headers}},{ok:true,code:'PINNED_HTTPS_RESPONSE_RECEIVED',statusCode:200,headers:{'content-length':'2'},body:'ok'});
  assert.equal(Object.getPrototypeOf(result.headers),null);
  assert.equal(listeners.size,0);
  signal.abort();
  assert.equal(requestDestroyed,false);
  assert.equal(responseDestroyed,false);
  assert.equal(listeners.size,0);
});


test('pinned HTTPS dispatch detaches abort listeners after every terminal failure', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const scenarios=[
    {code:'PINNED_HTTPS_REQUEST_FAILED',emit(request){queueMicrotask(()=>request.emit('error',new Error('private transport detail')));}},
    {code:'PINNED_HTTPS_TIMEOUT',timeout:true},
    {code:'PINNED_HTTPS_RESPONSE_ABORTED',response:true}
  ];
  for(const scenario of scenarios){
    const listeners=new Set();
    const signal={
      aborted:false,
      addEventListener(type,listener){if(type==='abort')listeners.add(listener);},
      removeEventListener(type,listener){if(type==='abort')listeners.delete(listener);},
      abort(){this.aborted=true;for(const listener of [...listeners])listener();}
    };
    let requestDestroyed=false,responseDestroyed=false;
    const httpsClient={request(options,callback){
      const request=new EventEmitter();
      request.write=()=>{};
      request.end=()=>{
        if(scenario.emit)scenario.emit(request);
        if(scenario.response){
          const response=new EventEmitter();
          response.statusCode=200;response.headers={};response.complete=false;
          response.destroy=()=>{responseDestroyed=true;};
          callback(response);
          queueMicrotask(()=>response.emit('aborted'));
        }
      };
      request.destroy=()=>{requestDestroyed=true;};
      request.setTimeout=(ms,handler)=>{if(scenario.timeout)queueMicrotask(handler);};
      return request;
    }};
    const result=await dispatchPinnedHttpsRequest(provider,resolution,{signal,httpsClient});
    assert.equal(result.code,scenario.code);
    assert.equal(listeners.size,0,scenario.code);
    signal.abort();
    assert.equal(listeners.size,0,scenario.code);
    if(scenario.code==='PINNED_HTTPS_TIMEOUT'||scenario.response)assert.equal(requestDestroyed,true,scenario.code);
    if(scenario.response)assert.equal(responseDestroyed,true,scenario.code);
  }
});



test('pinned HTTPS dispatch rejects a request that closes before any response', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false;
  const httpsClient={request() {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.end=()=>queueMicrotask(()=>{
      request.emit('close');
      request.emit('error',new Error('late socket failure'));
    });
    request.destroy=()=>{requestDestroyed=true;};
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_REQUEST_CLOSED_EARLY'});
  assert.equal(requestDestroyed,true);
});



test('pinned HTTPS dispatch rejects an incomplete response that closes before end', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter();
      response.statusCode=200;
      response.complete=false;
      response.headers={};
      response.destroy=()=>{};
      callback(response);
      queueMicrotask(()=>{
        response.emit('close');
        response.emit('data',Buffer.from('late bytes'));
        response.emit('end');
      });
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_CLOSED_EARLY',statusCode:200});
  assert.equal(requestDestroyed,true);
});


test('pinned HTTPS dispatch rejects partial bytes followed by an early close and ignores late completion', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter();
      response.statusCode=200;
      response.complete=false;
      response.headers={};
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      queueMicrotask(()=>{
        response.emit('data',Buffer.from('partial response'));
        response.emit('close');
        response.emit('data',Buffer.from('late bytes'));
        response.emit('end');
      });
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_CLOSED_EARLY',statusCode:200});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,false);
});


test('pinned HTTPS dispatch destroys response and request after a response stream error', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter();
      response.statusCode=502;
      response.complete=false;
      response.headers={};
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      queueMicrotask(()=>{
        response.emit('error',new Error('simulated response stream failure'));
        response.emit('data',Buffer.from('late bytes'));
        response.emit('end');
        response.emit('close');
      });
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_FAILED',statusCode:502});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,true);
});

test('pinned HTTPS dispatch destroys an aborted partial response and ignores late events', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  let requestDestroyed=false, responseDestroyed=false;
  const httpsClient={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{};
    request.destroy=()=>{requestDestroyed=true;};
    request.end=()=>{
      const response=new EventEmitter();
      response.statusCode=200;
      response.complete=false;
      response.headers={};
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
      queueMicrotask(()=>{
        response.emit('data',Buffer.from('partial response'));
        response.emit('aborted');
        response.emit('data',Buffer.from('late bytes'));
        response.emit('end');
        response.emit('close');
      });
    };
    return request;
  }};
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_ABORTED',statusCode:200});
  assert.equal(requestDestroyed,true);
  assert.equal(responseDestroyed,true);
});


test('pinned HTTPS dispatch destroys a request when abort fires during request construction', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  const controller=new AbortController();
  let requestDestroyed=false, requestEnded=false, requestWritten=false;
  const httpsClient={request() {
    controller.abort();
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.write=()=>{requestWritten=true;};
    request.end=()=>{requestEnded=true;};
    request.destroy=()=>{requestDestroyed=true;};
    return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{
    body:'must-not-send', signal:controller.signal, httpsClient
  });
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_ABORTED'});
  assert.equal(requestDestroyed,true);
  assert.equal(requestWritten,false);
  assert.equal(requestEnded,false);
});


test('side-effecting failover requires a stable idempotency key before dispatch', async () => {
  let calls=0;
  const result=await executeWithFailover({
    routes:[{id:'primary'},{id:'fallback'}],
    sideEffecting:true,
    invoke:async()=>{calls++;return {ok:true};}
  });
  assert.deepEqual(result,{ok:false,code:'IDEMPOTENCY_KEY_REQUIRED',attempts:[]});
  assert.equal(calls,0);
});

test('side-effecting failover forwards the exact same idempotency key on every attempt', async () => {
  const seen=[];
  const result=await executeWithFailover({
    routes:[{id:'primary'},{id:'fallback'}],
    sideEffecting:true,
    idempotencyKey:'hf-run-20261229-0001',
    invoke:async(route,context)=>{
      seen.push({route:route.id,key:context.idempotencyKey,attempt:context.attempt});
      if(route.id==='primary')throw Object.assign(new Error('retryable transport loss'),{retryable:true});
      return {ok:true,value:'committed'};
    }
  });
  assert.equal(result.ok,true);
  assert.deepEqual(seen,[
    {route:'primary',key:'hf-run-20261229-0001',attempt:1},
    {route:'fallback',key:'hf-run-20261229-0001',attempt:2}
  ]);
});

test('side-effecting failover rejects control characters and oversized idempotency keys before dispatch', async () => {
  for(const idempotencyKey of ['bad\nkey','x'.repeat(257)]){
    let calls=0;
    const result=await executeWithFailover({
      routes:[{id:'primary'},{id:'fallback'}],
      sideEffecting:true,
      idempotencyKey,
      invoke:async()=>{calls++;return {ok:true};}
    });
    assert.deepEqual(result,{ok:false,code:'IDEMPOTENCY_KEY_INVALID',attempts:[]});
    assert.equal(calls,0);
  }
});


test('side-effecting failover enforces the complete printable ASCII idempotency boundary', async () => {
  const validKey='!'.repeat(256);
  const seen=[];
  const accepted=await executeWithFailover({
    routes:[{id:'primary'}],
    sideEffecting:true,
    idempotencyKey:validKey,
    invoke:async(route,context)=>{seen.push(context.idempotencyKey);return {ok:true};}
  });
  assert.equal(accepted.ok,true);
  assert.deepEqual(seen,[validKey]);

  for(const idempotencyKey of [
    ' key', 'key ', 'bad\\0key', 'bad\\tkey', 'bad\\rkey',
    'bad\\x7fkey', 'café', 'x'.repeat(257)
  ]) {
    let calls=0;
    const result=await executeWithFailover({
      routes:[{id:'primary'},{id:'fallback'}],
      sideEffecting:true,
      idempotencyKey,
      invoke:async()=>{calls++;return {ok:true};}
    });
    assert.deepEqual(result,{ok:false,code:'IDEMPOTENCY_KEY_INVALID',attempts:[]});
    assert.equal(calls,0);
  }
});

test('pinned HTTPS dispatch fails closed on throwing asynchronous response-header accessors', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  let responseDestroyed=false, requestDestroyed=false;
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.end=()=>queueMicrotask(()=>{
      const response=new EventEmitter();
      response.statusCode=200;
      response.destroy=()=>{responseDestroyed=true;};
      Object.defineProperty(response,'headers',{get(){throw new Error('hostile headers getter');}});
      callback(response);
    });
    request.destroy=()=>{requestDestroyed=true;};
    return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_INVALID'});
  assert.equal(responseDestroyed,true);
  assert.equal(requestDestroyed,true);
});

test('pinned HTTPS dispatch fails closed on throwing raw-header Proxy traps', async () => {
  const { EventEmitter } = require('node:events');
  const provider={...providers[0],endpoint:'https://inference.example.com/v1'};
  let responseDestroyed=false, requestDestroyed=false;
  const fakeHttps={request(options,callback) {
    const request=new EventEmitter();
    request.setTimeout=()=>{};
    request.end=()=>queueMicrotask(()=>{
      const response=new EventEmitter();
      response.statusCode=200;
      response.headers={};
      response.rawHeaders=new Proxy([],{
        get(target,key,receiver){
          if(key==='length') throw new Error('hostile rawHeaders trap');
          return Reflect.get(target,key,receiver);
        }
      });
      response.destroy=()=>{responseDestroyed=true;};
      callback(response);
    });
    request.destroy=()=>{requestDestroyed=true;};
    return request;
  }};
  const resolution=await resolvePublicOnlineEndpoint(provider,{lookup:async()=>[{address:'8.8.8.8',family:4}]});
  const result=await dispatchPinnedHttpsRequest(provider,resolution,{httpsClient:fakeHttps});
  assert.deepEqual(result,{ok:false,code:'PINNED_HTTPS_RESPONSE_INVALID'});
  assert.equal(responseDestroyed,true);
  assert.equal(requestDestroyed,true);
});


test('role parity contains hostile array metadata without throwing', () => {
  const hostile = new Proxy(roles, { get(target, key, receiver) {
    if (key === 'length') throw new Error('hostile role collection');
    return Reflect.get(target, key, receiver);
  }});
  assert.deepEqual(validateRoleParity(hostile, roles), { ok:false, code:'ROLE_INPUT_INVALID' });
});

test('route negotiation contains hostile provider metadata without dispatching', () => {
  const hostileProvider = new Proxy(providers[0], { get(target, key, receiver) {
    if (key === 'mode') throw new Error('hostile provider metadata');
    return Reflect.get(target, key, receiver);
  }});
  assert.deepEqual(negotiateRoute({
    task: { sensitivity:'public', externalDataAllowed:true },
    providers: [hostileProvider],
    policy: { allowOnline:true, humanApproved:true }
  }), { ok:false, code:'INVALID_NEGOTIATION_INPUT', candidates:[] });
});
