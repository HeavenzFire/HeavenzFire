'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOrchestrator } = require('./orchestrator.cjs');

test('production /swarm/launch executes 64 forked workers over 10000 Dots with signed receipts', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-production-swarm-api-'));
  const token = 'production-swarm-api-test-token-0123456789';
  const app = createOrchestrator({
    port: 0,
    provider: 'llama-cpp',
    llamaCppUrl: 'http://127.0.0.1:18080',
    apiToken: token,
    scaleMaxWorkers: 64,
    swarmJobPath: path.join(root, 'swarm-jobs.jsonl'),
    swarmInjectKills: 8
  });
  t.after(async () => {
    if (app.server.listening) await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const idem = 'production-api-64x10000-20261229';

  for (const [method, url, body] of [
    ['GET', '/swarm/health'],
    ['GET', '/swarm/status'],
    ['POST', '/swarm/launch', { workers: 64, dots: 10000, idempotencyKey: idem }]
  ]) {
    const response = await fetch(base + url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, 401, method + ' ' + url + ' must reject missing bearer auth');
  }

  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json', 'idempotency-key': idem };
  const healthResponse = await fetch(base + '/swarm/health', { headers: { authorization: headers.authorization } });
  assert.equal(healthResponse.status, 200);
  const readiness = (await healthResponse.json()).readiness;
  assert.equal(readiness.integratedControlPlaneApi, 'SANDBOX_ONLY');
  assert.equal(readiness.verdict, 'HOLD');

  const launch = await fetch(base + '/swarm/launch', {
    method: 'POST', headers,
    body: JSON.stringify({ workers: 64, dots: 10000 })
  });
  assert.equal(launch.status, 202);
  let job = (await launch.json()).job;
  assert.equal(job.workers, 64);
  assert.equal(job.dots, 10000);
  assert.equal(job.executionPath, 'UnifiedField/LocalOrchestrator/orchestrator.cjs#runScaleDots');

  const deadline = Date.now() + 180000;
  while (job.status === 'queued' || job.status === 'running') {
    assert.ok(Date.now() < deadline, 'production API swarm job exceeded 180 seconds');
    await new Promise(resolve => setTimeout(resolve, 500));
    const status = await fetch(base + '/swarm/status?job_id=' + encodeURIComponent(job.jobId), {
      headers: { authorization: headers.authorization }
    });
    assert.equal(status.status, 200);
    job = (await status.json()).job;
  }

  assert.equal(job.status, 'completed', JSON.stringify(job));
  assert.equal(job.result.requestedWorkers, 64);
  assert.equal(job.result.dotCount, 10000);
  assert.equal(job.result.completed, 10000);
  assert.equal(job.result.uniqueReceipts, 10000);
  assert.equal(job.result.verifiedReceipts, 10000);
  assert.equal(job.result.errors, 0);
  assert.equal(job.result.killCount, 8);
  assert.equal(job.result.recoveries, 8);
  assert.equal(job.result.peakLiveWorkers, 64);
  assert.equal(job.result.peakActiveWorkers, 64);
  assert.ok(job.result.distinctPids >= 72);

  const replay = await fetch(base + '/swarm/launch', {
    method: 'POST', headers,
    body: JSON.stringify({ workers: 64, dots: 10000 })
  });
  assert.equal(replay.status, 200);
  const replayBody = await replay.json();
  assert.equal(replayBody.idempotentReplay, true);
  assert.equal(replayBody.job.jobId, job.jobId);

  const persisted = fs.readFileSync(path.join(root, 'swarm-jobs.jsonl'), 'utf8')
    .trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.ok(persisted.some(record => record.jobId === job.jobId && record.status === 'completed'));
  t.diagnostic(JSON.stringify({
    jobId: job.jobId,
    workers: job.result.requestedWorkers,
    dots: job.result.completed,
    uniqueReceipts: job.result.uniqueReceipts,
    verifiedReceipts: job.result.verifiedReceipts,
    injectedKills: job.result.killCount,
    recoveries: job.result.recoveries,
    peakWorkers: job.result.peakLiveWorkers,
    distinctPids: job.result.distinctPids,
    elapsedMs: job.result.elapsedMs,
    dotsPerSecond: job.result.dotsPerSecond,
    readiness: 'HOLD'
  }));
});
