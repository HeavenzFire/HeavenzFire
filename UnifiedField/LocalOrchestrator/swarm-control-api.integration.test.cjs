'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createOrchestrator } = require('./orchestrator.cjs');

test('production swarm API authenticates, idempotently launches 64 workers x 10000 Dots, and verifies receipts', { timeout: 180000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-swarm-api-integration-'));
  const token = 'integration-test-token-0123456789-abcdef';
  const app = createOrchestrator({
    provider: 'llama-cpp', host: '127.0.0.1', port: 18797, maxMemoryMb: 4096,
    scaleMaxWorkers: 64, apiToken: token,
    ledgerPath: path.join(root, 'tasks.jsonl'),
    workerLeaseLogPath: path.join(root, 'worker-leases.jsonl'),
    admissionJournalPath: path.join(root, 'admission.jsonl'),
    swarmJobPath: path.join(root, 'swarm-jobs.jsonl')
  });
  try {
    await new Promise((resolve, reject) => { app.server.once('error', reject); app.server.listen(0, '127.0.0.1', resolve); });
    const base = 'http://127.0.0.1:' + app.server.address().port;
    const denied = await fetch(base + '/swarm/status');
    assert.equal(denied.status, 401, 'missing bearer token must fail closed');
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json', 'idempotency-key': 'integrated-64x10k-2026' };
    const launched = await fetch(base + '/swarm/launch', { method: 'POST', headers, body: JSON.stringify({ workers: 64, dots: 10000 }) });
    assert.equal(launched.status, 202);
    const first = await launched.json();
    assert.equal(first.job.workers, 64);
    assert.equal(first.job.dots, 10000);
    const replay = await fetch(base + '/swarm/launch', { method: 'POST', headers, body: JSON.stringify({ workers: 64, dots: 10000 }) });
    assert.equal(replay.status, 200);
    const replayBody = await replay.json();
    assert.equal(replayBody.idempotentReplay, true);
    assert.equal(replayBody.job.jobId, first.job.jobId);
    const deadline = Date.now() + 150000;
    let final;
    let pollDelayMs = 1000;
    while (Date.now() < deadline) {
      const response = await fetch(base + '/swarm/status?job_id=' + encodeURIComponent(first.job.jobId), { headers: { authorization: 'Bearer ' + token } });
      assert.equal(response.status, 200);
      final = (await response.json()).job;
      if (final.status === 'completed' || final.status === 'failed') break;
      await new Promise(resolve => setTimeout(resolve, pollDelayMs));
      pollDelayMs = Math.min(10000, pollDelayMs * 2);
    }
    assert.equal(final.status, 'completed', JSON.stringify(final));
    assert.equal(final.result.completed, 10000);
    assert.equal(final.result.uniqueReceipts, 10000);
    assert.equal(final.result.verifiedReceipts, 10000);
    assert.equal(final.result.errors, 0);
    const health = await fetch(base + '/health');
    const healthBody = await health.json();
    assert.equal(healthBody.readinessGates.peerOrchestratorFailover, 'HOLD');
    assert.equal(healthBody.readinessGates.exactProductionEntrypointKillRestart, 'HOLD');
  } finally {
    if (app.server.listening) await new Promise(resolve => app.server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
