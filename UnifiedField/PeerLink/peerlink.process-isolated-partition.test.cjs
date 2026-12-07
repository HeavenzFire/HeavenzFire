'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const TOKEN = 'peerlink-process-partition-test-' + 'x'.repeat(40);

function startCoordinator(journalPath) {
  const source = [
    "'use strict';",
    "const { createPeerLinkHub } = require('./UnifiedField/PeerLink/peerlink-hub.cjs');",
    "const hub = createPeerLinkHub({ token: process.env.PEERLINK_TEST_TOKEN, host: '127.0.0.1', port: 0, journalPath: process.env.PEERLINK_TEST_JOURNAL, leaseMs: 10000 });",
    "hub.listen().then(address => process.stdout.write(JSON.stringify({ port: address.port, pid: process.pid }) + '\\n')).catch(error => { process.stderr.write(String(error.stack || error)); process.exit(1); });"
  ].join('\n');
  const child = spawn(process.execPath, ['-e', source], {
    cwd: process.cwd(),
    env: { ...process.env, PEERLINK_TEST_TOKEN: TOKEN, PEERLINK_TEST_JOURNAL: journalPath },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return new Promise((resolve, reject) => {
    let output = '';
    let errors = '';
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('coordinator_start_timeout: ' + errors));
    }, 10000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      const newline = output.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timeout);
      try {
        const ready = JSON.parse(output.slice(0, newline));
        resolve({ child, base: 'http://127.0.0.1:' + ready.port + '/', pid: ready.pid });
      } catch (error) {
        child.kill('SIGKILL');
        reject(new Error('coordinator_invalid_ready_message: ' + error.message));
      }
    });
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', code => {
      if (code !== null && output.indexOf('\n') < 0) {
        clearTimeout(timeout);
        reject(new Error('coordinator_exited_before_ready: ' + code + ' ' + errors));
      }
    });
  });
}

function startWorkerAt(peerId, base) {
  const source = [
    "'use strict';",
    "const readline = require('node:readline');",
    "const crypto = require('node:crypto');",
    "let session = null;",
    "const base = process.env.PEERLINK_WORKER_URL;",
    "const token = process.env.PEERLINK_TEST_TOKEN;",
    "const peerId = process.env.PEERLINK_WORKER_ID;",
    "async function request(route, bearer, body) {",
    " const response = await fetch(new URL(route, base), { method: 'POST', headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' }, body: JSON.stringify(body) });",
    " return { status: response.status, data: await response.json().catch(() => ({})) };",
    "}",
    "async function execute(command) {",
    " if (command.op === 'register') { const nonce = crypto.randomBytes(24).toString('base64url'); const r = await request('/v1/peers/register', token, { protocol_version: 2, peer_id: peerId, client_nonce: nonce, capabilities: ['inference.chat'] }); if (r.status === 200) session = r.data.session_token; return { ...r, pid: process.pid }; }",
    " if (!session) throw new Error('worker_not_registered');",
    " if (command.op === 'poll') return { ...(await request('/v1/peers/poll', session, { peer_id: peerId })), pid: process.pid };",
    " if (command.op === 'heartbeat') return { ...(await request('/v1/peers/heartbeat', session, { peer_id: peerId })), pid: process.pid };",
    " if (command.op === 'result') return { ...(await request('/v1/peers/result', session, { peer_id: peerId, task_id: command.taskId, fence_token: command.fenceToken, ok: true, result: { worker: peerId } })), pid: process.pid };",
    " throw new Error('unknown_command');",
    "}",
    "const input = readline.createInterface({ input: process.stdin });",
    "input.on('line', async line => { let id = null; try { const m = JSON.parse(line); id = m.id; const result = await execute(m.command); process.stdout.write(JSON.stringify({ id, result }) + '\\n'); } catch (error) { process.stdout.write(JSON.stringify({ id, error: String(error.message || error) }) + '\\n'); } });"
  ].join('\n');
  const child=spawn(process.execPath,['-e',source],{
    cwd:process.cwd(),
    env:{...process.env,PEERLINK_TEST_TOKEN:TOKEN,PEERLINK_WORKER_URL:base,PEERLINK_WORKER_ID:peerId},
    stdio:['pipe','pipe','pipe']
  });
  let nextId=1;
  let buffer='';
  const pending=new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    buffer+=chunk;
    for(;;){
      const index=buffer.indexOf('\n');
      if(index<0)break;
      const line=buffer.slice(0,index);buffer=buffer.slice(index+1);
      let message;
      try{message=JSON.parse(line);}catch{continue;}
      const waiter=pending.get(message.id);
      if(waiter){pending.delete(message.id);waiter.resolve(message);}
    }
  });
  child.stderr.setEncoding('utf8');
  let stderr='';
  child.stderr.on('data',chunk=>{stderr+=chunk;});
  return {
    child,
    pid:child.pid,
    command(command){
      const id=nextId++;
      return new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{
          if(pending.delete(id))reject(new Error('worker_rpc_timeout: '+stderr));
        },15000);
        pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value);},reject});
        child.stdin.write(JSON.stringify({id,command})+'\n');
      });
    }
  };
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve,reject)=>{
    child.once('exit',resolve);
    child.once('error',reject);
    child.kill('SIGKILL');
  });
}

async function createPartitionProxy(targetPort) {
  const sockets=new Set();
  let partitioned=false;
  const server=net.createServer(client=>{
    if(partitioned){client.destroy();return;}
    const upstream=net.createConnection({host:'127.0.0.1',port:targetPort});
    sockets.add(client);sockets.add(upstream);
    client.on('close',()=>sockets.delete(client));
    upstream.on('close',()=>sockets.delete(upstream));
    client.on('error',()=>upstream.destroy());
    upstream.on('error',()=>client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  return {
    base:'http://127.0.0.1:'+server.address().port+'/',
    partition(){
      partitioned=true;
      for(const socket of sockets)socket.destroy();
      sockets.clear();
    },
    heal(){partitioned=false;},
    close(){partitioned=true;for(const socket of sockets)socket.destroy();sockets.clear();return new Promise(resolve=>server.close(()=>resolve()));}
  };
}

function requestController(base, route, body, method='POST') {
  return fetch(new URL(route,base),{
    method,
    headers:{authorization:'Bearer '+TOKEN,...(body?{'content-type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
}

test('independent worker processes survive a TCP partition and stale owner is fenced', async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'peerlink-process-partition-'));
  const journalPath=path.join(directory,'events.jsonl');
  const workers=[];
  let coordinator;
  let proxy;
  t.after(async()=>{
    if(proxy)await proxy.close().catch(()=>{});
    for(const worker of workers)await stop(worker.child).catch(()=>{});
    if(coordinator)await stop(coordinator.child).catch(()=>{});
    fs.rmSync(directory,{recursive:true,force:true});
  });

  coordinator=await startCoordinator(journalPath);
  proxy=await createPartitionProxy(Number(new URL(coordinator.base).port));
  const workerA=startWorkerAt('partition-worker-a',proxy.base);
  const workerB=startWorkerAt('partition-worker-b',coordinator.base);
  workers.push(workerA,workerB);
  assert.notEqual(workerA.pid,workerB.pid);
  assert.notEqual(workerA.pid,coordinator.pid);
  assert.notEqual(workerB.pid,coordinator.pid);

  const [registeredA,registeredB]=await Promise.all([
    workerA.command({op:'register'}),
    workerB.command({op:'register'})
  ]);
  assert.equal(registeredA.result.status,200);
  assert.equal(registeredB.result.status,200);

  const queued=await requestController(coordinator.base,'/v1/tasks',{
    task:{
      task_id:'partition-owned-task',
      idempotency_key:'partition-owned-task-idem',
      type:'inference.chat',
      payload:{model:'partition-test-model',messages:[{role:'user',content:'exercise partition recovery'}]}
    }
  });
  assert.equal(queued.status,202);

  const firstClaim=await workerA.command({op:'poll'});
  assert.equal(firstClaim.result.status,200);
  assert.equal(firstClaim.result.data.task.task_id,'partition-owned-task');
  assert.equal(firstClaim.result.data.fence_token,1);

  // Isolate worker A only; coordinator and worker B retain their direct path.
  proxy.partition();
  const heartbeatDuringPartition=await workerA.command({op:'heartbeat'});
  assert.ok(heartbeatDuringPartition.error, 'partitioned worker must lose its TCP request');
  const survivingHeartbeat = await workerB.command({op:'heartbeat'});
  assert.equal(survivingHeartbeat.result.status, 200, 'unpartitioned worker must remain connected');

  const waitStarted=Date.now();
  await new Promise(resolve=>setTimeout(resolve,10100));
  const secondClaim=await workerB.command({op:'poll'});
  assert.equal(secondClaim.result.status,200);
  assert.equal(secondClaim.result.data.task.task_id,'partition-owned-task');
  assert.equal(secondClaim.result.data.fence_token,2);
  const leaseRecoveryMs=Date.now()-waitStarted;

  proxy.heal();
  const staleResult=await workerA.command({
    op:'result',taskId:'partition-owned-task',fenceToken:1
  });
  assert.equal(staleResult.result.status,409);
  assert.equal(staleResult.result.data.error,'task_lease_not_owned');

  const acceptedResult=await workerB.command({
    op:'result',taskId:'partition-owned-task',fenceToken:2
  });
  assert.equal(acceptedResult.result.status,200);

  const finalResponse=await requestController(coordinator.base,'/v1/tasks/partition-owned-task',null,'GET');
  assert.equal(finalResponse.status,200);
  const finalTask=(await finalResponse.json()).task;
  assert.equal(finalTask.status,'COMPLETED');
  assert.equal(finalTask.peer_id,'partition-worker-b');
  assert.equal(finalTask.fence_token,2);
  assert.equal(finalTask.result.worker,'partition-worker-b');

  console.log('PEERLINK_PROCESS_PARTITION_OBSERVATIONS '+JSON.stringify({
    coordinatorPid:coordinator.pid,
    workerPids:[workerA.pid,workerB.pid],
    independentWorkerProcesses:2,
    partitionedWorker:'partition-worker-a',
    survivingWorker:'partition-worker-b',
    fenceSequence:[1,2],
    leaseRecoveryMs
  }));
});
