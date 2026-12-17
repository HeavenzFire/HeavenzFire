'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createProcessGuardian, validateService, defaultServiceSpecs } = require('./guardian.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  throw Error('condition_timeout');
}
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-canopy-guardian-'));
  const script = path.join(root, 'worker.cjs');
  const portServer = require('node:net').createServer();
  return new Promise((resolve, reject) => {
    portServer.once('error', reject);
    portServer.listen(0, '127.0.0.1', () => {
      const port = portServer.address().port;
      portServer.close(() => {
        fs.writeFileSync(script, [
          "'use strict';",
          "const http=require('node:http'),fs=require('node:fs');",
          "const counter=process.env.COUNTER_FILE;",
          "fs.appendFileSync(counter,'boot\\n');",
          "if(process.env.HF_PEERLINK_TOKEN)fs.appendFileSync(counter+'.leak','leaked\\n');",
          "const server=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({ok:true,healthy:process.env.HEALTHY!=='false'}));});",
          "server.listen(Number(process.env.PORT),'127.0.0.1');",
          "process.on('SIGTERM',()=>server.close(()=>process.exit(0)));"
        ].join(''));
        resolve({ root, script, port, counter: path.join(root, 'boots.log') });
      });
    });
  });
}
test('guardian only accepts repo-contained scripts and loopback health targets', async () => {
  const f = await fixture();
  try {
    assert.throws(() => validateService({ id: 'worker-a', script: '..\\outside.cjs', healthUrl: 'http://127.0.0.1:1' }, f.root), /outside_repo/);
    assert.throws(() => validateService({ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://example.com/health' }, f.root), /loopback_http/);
    assert.throws(() => validateService({ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://127.0.0.1/?token=x' }, f.root), /loopback_http/);
  } finally { fs.rmSync(f.root, { recursive: true, force: true }); }
});
test('guardian starts workers, probes health, and exposes a read-only loopback API', async t => {
  const f = await fixture();
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 250,
    services: [{ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter } }]
  });
  t.after(async () => { await guardian.stop(); fs.rmSync(f.root, { recursive: true, force: true }); });
  const address = await guardian.start();
  await waitFor(() => guardian.getSnapshot().services[0].state === 'UP');
  const base = 'http://127.0.0.1:' + address.port;
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await (await fetch(base + '/snapshot')).json()).healthy, true);
  assert.equal((await fetch(base + '/snapshot', { method: 'POST' })).status, 405);
  assert.equal(fs.readFileSync(f.counter, 'utf8').trim().split(/\r?\n/).length, 1);
});
test('guardian restarts a worker after an unexpected process exit without duplicate instances', async t => {
  const f = await fixture();
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 100,
    baseBackoffMs: 100, maxBackoffMs: 200,
    services: [{ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter } }]
  });
  t.after(async () => { await guardian.stop(); fs.rmSync(f.root, { recursive: true, force: true }); });
  await guardian.start();
  const firstPid = await waitFor(() => guardian.getSnapshot().services[0].pid);
  await waitFor(() => fs.existsSync(f.counter) && fs.readFileSync(f.counter, 'utf8').trim().length > 0);
  process.kill(firstPid);
  await waitFor(() => {
    const r = guardian.getSnapshot().services[0];
    return r.restartCount >= 1 && r.pid && r.pid !== firstPid ? r : null;
  });
  await waitFor(() => guardian.getSnapshot().services[0].state === 'UP');
  assert.ok(fs.readFileSync(f.counter, 'utf8').trim().split(/\r?\n/).length >= 2);
});
test('guardian shutdown stops managed workers and prevents respawn', async t => {
  const f = await fixture();
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 100,
    services: [{ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter } }]
  });
  const address = await guardian.start();
  const firstPid = await waitFor(() => guardian.getSnapshot().services[0].pid);
  await waitFor(() => fs.existsSync(f.counter));
  await guardian.stop();
  await sleep(400);
  assert.equal(guardian.getSnapshot().services[0].state, 'STOPPED');
  assert.equal(guardian.getSnapshot().services[0].pid, null);
  assert.equal(fs.readFileSync(f.counter, 'utf8').trim().split(/\r?\n/).length, 1);
  assert.ok(firstPid > 0);
  assert.equal(address.port > 0, true);
  fs.rmSync(f.root, { recursive: true, force: true });
});

test('default service graph is loopback-only and assigns secrets only to the service that needs them', () => {
  const saved = {
    peer: process.env.HF_PEERLINK_TOKEN,
    bearer: process.env.HF_ORCHESTRATOR_BEARER_TOKEN,
    approval: process.env.HF_APPROVAL_HMAC_KEY
  };
  process.env.HF_PEERLINK_TOKEN = 'peer-secret-test';
  process.env.HF_ORCHESTRATOR_BEARER_TOKEN = 'orchestrator-secret-test';
  process.env.HF_APPROVAL_HMAC_KEY = 'approval-secret-test';
  try {
    const specs = defaultServiceSpecs();
    assert.deepEqual(specs.map(x => x.id), ['peerlink','peerlink-agent','orchestrator','rootkeeper','canopy']);
    assert.ok(specs.every(x => new URL(x.healthUrl).hostname === '127.0.0.1'));
    assert.equal(specs[0].env.HF_PEERLINK_TOKEN, 'peer-secret-test');
    assert.equal(specs[0].env.HF_ORCHESTRATOR_BEARER_TOKEN, undefined);
    assert.equal(specs[1].env.HF_PEERLINK_TOKEN, 'peer-secret-test');
    assert.equal(specs[1].env.HF_PEERLINK_HUB_URL, 'http://127.0.0.1:18990/');
    assert.equal(specs[1].env.HF_PEERLINK_INFERENCE_URL, 'http://127.0.0.1:11434');
    assert.equal(specs[1].env.HF_PEERLINK_MODEL, 'qwen2.5:0.5b');
    assert.equal(specs[1].healthMode, 'liveness');
    assert.equal(specs[2].env.HF_ORCHESTRATOR_BEARER_TOKEN, 'orchestrator-secret-test');
    assert.equal(specs[2].env.HF_APPROVAL_HMAC_KEY, 'approval-secret-test');
    assert.equal(specs[2].env.HF_PEERLINK_TOKEN, 'peer-secret-test');
    assert.equal(specs[2].env.HF_ORCHESTRATOR_PROVIDER, 'peerlink');
    assert.equal(specs[4].healthMode, 'liveness');
  } finally {
    for (const [key,value] of [
      ['HF_PEERLINK_TOKEN',saved.peer],
      ['HF_ORCHESTRATOR_BEARER_TOKEN',saved.bearer],
      ['HF_APPROVAL_HMAC_KEY',saved.approval]
    ]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test('guardian does not leak one service secret into another managed child', async t => {
  const f = await fixture();
  const saved = process.env.HF_PEERLINK_TOKEN;
  process.env.HF_PEERLINK_TOKEN = 'must-not-leak';
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 150,
    services: [{ id: 'worker-a', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter } }]
  });
  t.after(async () => {
    await guardian.stop();
    if (saved === undefined) delete process.env.HF_PEERLINK_TOKEN; else process.env.HF_PEERLINK_TOKEN = saved;
    fs.rmSync(f.root, { recursive: true, force: true });
  });
  await guardian.start();
  await waitFor(() => guardian.getSnapshot().services[0].state === 'UP');
  assert.equal(fs.existsSync(f.counter + '.leak'), false);
});

test('liveness health mode avoids dependency cycles for the supervisor child', async t => {
  const f = await fixture();
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 150,
    services: [{ id: 'canopy', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', healthMode: 'liveness', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter, HEALTHY: 'false' } }]
  });
  t.after(async () => { await guardian.stop(); fs.rmSync(f.root, { recursive: true, force: true }); });
  await guardian.start();
  await waitFor(() => guardian.getSnapshot().services[0].state === 'UP');
  await sleep(450);
  const service = guardian.getSnapshot().services[0];
  assert.equal(service.state, 'UP');
  assert.equal(service.restartCount, 0);
});

test('strict health mode restarts a child that reports unhealthy', async t => {
  const f = await fixture();
  const guardian = createProcessGuardian({
    repoRoot: f.root, logDir: path.join(f.root, 'logs'), port: 0, intervalMs: 150,
    services: [{ id: 'unhealthy', script: 'worker.cjs', healthUrl: 'http://127.0.0.1:' + f.port + '/health', startupGraceMs: 1000, env: { PORT: String(f.port), COUNTER_FILE: f.counter, HEALTHY: 'false' } }]
  });
  t.after(async () => { await guardian.stop(); fs.rmSync(f.root, { recursive: true, force: true }); });
  await guardian.start();
  await waitFor(() => guardian.getSnapshot().services[0].restartCount >= 1, 6000);
  assert.ok(guardian.getSnapshot().services[0].lastError);
});