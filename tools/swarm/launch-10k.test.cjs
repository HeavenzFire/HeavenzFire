'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

test('tools/swarm launch-10k entrypoint runs 256 forked workers and persists signed 10k proof', { timeout: 240000 }, () => {
  const root = path.resolve(__dirname, '../..');
  const entrypoint = path.join(__dirname, 'launch-10k.cjs');
  const out = path.join(root, 'artifacts', 'launch-10k-ci-proof');
  fs.rmSync(out, { recursive: true, force: true });
  const run = spawnSync(process.execPath, [entrypoint, '--workers', '256', '--dots', '10000',
      '--inject-kills', '64', '--delay-ms', '60', '--heartbeat-ms', '25', '--lease-ms', '10000', '--out', out], {
      cwd: root, encoding: 'utf8', timeout: 210000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env }
    });
    assert.equal(run.error, undefined, run.error && run.error.message);
    assert.equal(run.status, 0, run.stderr);
    const receipt = JSON.parse(fs.readFileSync(path.join(out, 'receipt.json'), 'utf8'));
    const verification = JSON.parse(fs.readFileSync(path.join(out, 'receipt-verification.json'), 'utf8'));
    const publicKey = fs.readFileSync(path.join(out, 'receipt-public-key.pem'), 'utf8');
    const signature = Buffer.from(fs.readFileSync(path.join(out, 'receipt.sig'), 'utf8').trim(), 'base64');
    const payload = fs.readFileSync(path.join(out, 'receipt.json'));
    assert.equal(receipt.entrypoint, 'tools/swarm/launch-10k.cjs');
    assert.equal(receipt.invocation.workers, 256);
    assert.equal(receipt.invocation.dots, 10000);
    assert.equal(receipt.invocation.spawnWaveSize, 16);
    assert.equal(receipt.invocation.spawnWaveIntervalMs, 50);
    assert.equal(receipt.invocation.startupTimeoutMs, 120000);
    assert.ok(Number.isSafeInteger(receipt.invocation.rssGuardBytes));
    assert.ok(receipt.invocation.rssGuardBytes >= 256 * 1024 * 1024);
    assert.equal(receipt.metrics.rssGuardBytes, receipt.invocation.rssGuardBytes);
    assert.equal(receipt.metrics.spawnWaveSize, 16);
    assert.equal(receipt.metrics.spawnWaveIntervalMs, 50);
    assert.equal(receipt.metrics.startupTimeoutMs, 120000);
    assert.equal(receipt.metrics.rssGuardBytes, receipt.invocation.rssGuardBytes);
    assert.ok(receipt.metrics.startupReadyWorkers >= 256);
    assert.ok(receipt.metrics.spawnWaveCount >= 16);
    assert.ok(receipt.metrics.startupDurationMs > 0);
    assert.equal(receipt.metrics.completed, 10000);
    assert.equal(receipt.metrics.uniqueReceipts, 10000);
    assert.equal(receipt.metrics.verifiedReceipts, 10000);
    assert.equal(receipt.metrics.peakLiveWorkers, 256);
    assert.equal(receipt.metrics.killCount, 64);
    assert.equal(receipt.metrics.recoveries, 64);
    assert.ok(receipt.metrics.heartbeatCount > 0);
    assert.equal(receipt.metrics.errors, 0);
    assert.ok(receipt.metrics.distinctPids >= 320);
    assert.ok(receipt.metrics.latencyMs.p50 > 0);
    assert.ok(receipt.metrics.latencyMs.p95 >= receipt.metrics.latencyMs.p50);
    assert.equal(verification.summarySignatureVerified, true);
    assert.equal(verification.workerReceiptsVerified, true);
    assert.equal(verification.workerReceiptCount, 10000);
    assert.equal(crypto.verify(null, payload, publicKey, signature), true);
    assert.equal(fs.readFileSync(path.join(out, 'worker-receipts.jsonl'), 'utf8').trim().split(/\r?\n/).length, 10000);
});
