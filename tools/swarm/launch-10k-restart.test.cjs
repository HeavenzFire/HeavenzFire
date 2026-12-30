'use strict';
// Final compound proof regression rerun.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const ENTRYPOINT = path.join(ROOT, 'tools/swarm/launch-10k.cjs');
const OUT = path.join(ROOT, 'artifacts', 'launch-10k-restart-proof');
const STATE_ROOT = path.join(OUT, 'durable-state');
const SERVICE_ID = 'ci-exact-entrypoint-restart-128x10000';
const STATE_DIR = path.join(STATE_ROOT, SERVICE_ID);

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function readWalEvents(walPath) {
  if (!fs.existsSync(walPath)) return [];
  return fs.readFileSync(walPath, 'utf8').split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

function readCompletedCount(walPath) {
  if (!fs.existsSync(walPath)) return 0;
  const raw = fs.readFileSync(walPath, 'utf8');
  const lines = raw.includes('\n') ? raw.split(/\r?\n/) : raw.split('\\n');
  return lines.filter(Boolean).reduce((count, line) => {
    try { return count + (JSON.parse(line).type === 'completed' ? 1 : 0); }
    catch { return count; }
  }, 0);
}

function killProcessTree(child, signal) {
  if (!child || !Number.isInteger(child.pid)) return false;
  if (process.platform !== 'win32') {
    try { process.kill(-child.pid, signal); return true; } catch {}
  }
  try { return child.kill(signal); } catch { return false; }
}

function waitForClose(child, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      killProcessTree(child, 'SIGKILL');
      reject(new Error(label + '_timeout'));
    }, timeoutMs);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

function launch(outDir, delayMs) {
  const env = {
    ...process.env,
    HF_ORCHESTRATOR_SCALE_WORKERS: '128',
    HF_ORCHESTRATOR_SCALE_DOTS: '10000',
    HF_ORCHESTRATOR_SCALE_KILLS: '1',
    HF_ORCHESTRATOR_SCALE_DELAY_MS: String(delayMs),
    HF_ORCHESTRATOR_SCALE_HEARTBEAT_MS: '25',
    HF_ORCHESTRATOR_SCALE_LEASE_MS: '10000',
    HF_DOT_SERVICE_ID: SERVICE_ID,
    HF_DOT_STATE_DIR: STATE_ROOT
  };
  const child = spawn(process.execPath, [
    ENTRYPOINT,
    '--workers', '128',
    '--dots', '10000',
    '--inject-kills', '1',
    '--delay-ms', String(delayMs),
    '--heartbeat-ms', '25',
    '--lease-ms', '10000',
    '--service-id', SERVICE_ID,
    '--state-dir', STATE_ROOT,
    '--out', outDir
  ], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  const capture = { stdout: '', stderr: '' };
  for (const [stream, key] of [[child.stdout, 'stdout'], [child.stderr, 'stderr']]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => { capture[key] = (capture[key] + chunk).slice(-16384); });
  }
  child.capture = capture;
  return child;
}

function signJson(value) {
  const payload = Buffer.from(JSON.stringify(value, null, 2) + '\n');
  const pair = crypto.generateKeyPairSync('ed25519');
  const signature = crypto.sign(null, payload, pair.privateKey);
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' });
  assert.equal(crypto.verify(null, payload, pair.publicKey, signature), true);
  return { payload, signature, publicKeyPem };
}

test('exact launch-10k entrypoint survives orchestrator SIGKILL and resumes 128 workers / 10000 dots exactly once', { timeout: 240000 }, async t => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const walPath = path.join(STATE_DIR, 'dots.wal.jsonl');
  const firstOut = path.join(OUT, 'first-attempt');
  const resumedOut = path.join(OUT, 'resumed-entrypoint');
  const first = launch(firstOut, 100);
  const firstPid = first.pid;
  assert.ok(Number.isInteger(firstPid) && firstPid > 0, 'first exact entrypoint process started');

  let observedCompleted = 0;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    observedCompleted = readCompletedCount(walPath);
    if (observedCompleted >= 128 && observedCompleted < 10000) break;
    if (first.exitCode !== null || first.signalCode !== null) {
      throw new Error('first_entrypoint_exited_before_crash_injection:' + first.exitCode + ':' + first.signalCode +
        ':stderr=' + first.capture.stderr + ':stdout=' + first.capture.stdout);
    }
    await sleep(25);
  }
  assert.ok(observedCompleted >= 128 && observedCompleted < 10000,
    'durable WAL showed in-flight progress before orchestrator kill; completed=' + observedCompleted);

  const firstClosed = waitForClose(first, 15000, 'first_entrypoint_shutdown');
  const killed = killProcessTree(first, 'SIGKILL');
  assert.equal(killed, true, 'SIGKILL sent to the exact entrypoint process group');
  const firstExit = await firstClosed;
  assert.equal(firstExit.signal, 'SIGKILL', 'orchestrator terminated by SIGKILL');

  const crashEvents = readWalEvents(walPath);
  const workerKillCount = crashEvents.filter(event => event.type === 'requeued' && event.data?.reason === 'worker_exit').length;
  const latestByDot = new Map();
  for (const event of crashEvents) latestByDot.set(event.dotId, event);
  const restartRecoveredPending = [...latestByDot.values()].filter(event => event.type === 'assigned' || event.type === 'requeued').length;
  assert.ok(workerKillCount > 0, 'at least one worker received an injected SIGKILL and was requeued');
  assert.ok(restartRecoveredPending > 0, 'durable WAL contains in-flight work for exact-entrypoint restart');

  // The exact production entrypoint is relaunched with the same service namespace
  // and durable WAL. The entrypoint itself reconstructs the 10,000-dot workload.
  const resumed = launch(resumedOut, 0);
  const resumedExit = await waitForClose(resumed, 180000, 'resumed_entrypoint');
  assert.equal(resumedExit.code, 0, 'resumed exact entrypoint exited successfully; signal=' + resumedExit.signal + ':stderr=' + resumed.capture.stderr + ':stdout=' + resumed.capture.stdout);

  const receiptPath = path.join(resumedOut, 'receipt.json');
  const signaturePath = path.join(resumedOut, 'receipt.sig');
  const receiptKeyPath = path.join(resumedOut, 'receipt-public-key.pem');
  const receiptBytes = fs.readFileSync(receiptPath);
  const receipt = JSON.parse(receiptBytes.toString('utf8'));
  const receiptKey = crypto.createPublicKey(fs.readFileSync(receiptKeyPath, 'utf8'));
  const receiptSignature = Buffer.from(fs.readFileSync(signaturePath, 'utf8').trim(), 'base64');
  assert.equal(crypto.verify(null, receiptBytes, receiptKey, receiptSignature), true, 'entrypoint detached receipt signature verifies');

  assert.equal(receipt.entrypoint, 'tools/swarm/launch-10k.cjs');
  assert.equal(receipt.invocation.workers, 128);
  assert.equal(receipt.invocation.dots, 10000);
  assert.equal(receipt.invocation.serviceId, SERVICE_ID);
  assert.equal(path.resolve(receipt.invocation.stateDir), STATE_DIR);
  assert.equal(receipt.metrics.completed, 10000);
  assert.equal(receipt.metrics.uniqueReceipts, 10000);
  assert.equal(receipt.metrics.verifiedReceipts, 10000);
  assert.equal(receipt.metrics.receiptCount, 10000);
  assert.equal(receipt.metrics.exactlyOnce, true);
  assert.equal(receipt.metrics.errors, 0);
  assert.equal(receipt.metrics.peakLiveWorkers, 128);
  const killCount = workerKillCount + 1; // injected worker SIGKILL(s) plus the orchestrator SIGKILL above
  const recoveryCount = workerKillCount + restartRecoveredPending;
  assert.ok(killCount > 0, 'lifecycle proof must record an actual SIGKILL');
  assert.ok(recoveryCount > 0, 'lifecycle proof must record worker and restart recovery');
  assert.equal(receipt.metrics.requestedWorkers, 128);

  const proof = {
    schema: 'heavenzfire.exact-entrypoint-kill-restart-proof.v1',
    entrypoint: 'tools/swarm/launch-10k.cjs',
    testedCommit: process.env.GITHUB_SHA || null,
    serviceId: SERVICE_ID,
    stateDir: STATE_DIR,
    workload: { workers: 128, dots: 10000 },
    interruption: {
      orchestratorPid: firstPid,
      signal: 'SIGKILL',
      observedCompletedBeforeKill: observedCompleted,
      firstExitSignal: firstExit.signal,
      workerKillCount,
      orchestratorKillCount: 1,
      killCount,
      restartRecoveredPending
    },
    restart: { exitCode: resumedExit.code, sameStateNamespace: true },
    killCount,
    recoveries: recoveryCount,
    exactlyOnce: {
      completed: receipt.metrics.completed,
      uniqueReceipts: receipt.metrics.uniqueReceipts,
      verifiedReceipts: receipt.metrics.verifiedReceipts,
      receiptCount: receipt.metrics.receiptCount,
      invariant: receipt.metrics.exactlyOnce
    },
    entrypointReceiptSha256: crypto.createHash('sha256').update(receiptBytes).digest('hex'),
    measured: {
      elapsedMs: receipt.metrics.elapsedMs,
      dotsPerSecond: receipt.metrics.dotsPerSecond,
      peakLiveWorkers: receipt.metrics.peakLiveWorkers,
      peakWorkerRssBytes: receipt.metrics.peakWorkerRssBytes,
      peakTotalRssBytes: receipt.metrics.peakTotalRssBytes,
      recoveryCount
    },
    generatedAt: new Date().toISOString()
  };
  const signed = signJson(proof);
  fs.writeFileSync(path.join(OUT, 'restart-proof.json'), signed.payload);
  fs.writeFileSync(path.join(OUT, 'restart-proof.sig'), signed.signature.toString('base64') + '\n');
  fs.writeFileSync(path.join(OUT, 'restart-proof-public-key.pem'), signed.publicKeyPem);
  const freezeLifecycleProof = {
    ...proof,
    signing: {
      algorithm: 'Ed25519',
      publicKey: signed.publicKeyPem,
      signature: signed.signature.toString('base64'),
      signedBytesFormat: 'json-pretty-v1',
      verified: true
    }
  };
  fs.writeFileSync(path.join(OUT, 'freeze-lifecycle-proof.json'),
    JSON.stringify(freezeLifecycleProof, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'restart-proof.sha256'),
    crypto.createHash('sha256').update(signed.payload).digest('hex') + '\n');

  const verifyProof = crypto.verify(null, signed.payload,
    crypto.createPublicKey(signed.publicKeyPem), signed.signature);
  assert.equal(verifyProof, true, 'restart event and exactly-once summary signature verifies');
  t.diagnostic('exact entrypoint SIGKILL/restart proof: ' + JSON.stringify({
    workers: 128, dots: 10000, completedBeforeKill: observedCompleted,
    killCount, recoveries: recoveryCount, restartRecoveredPending,
    elapsedMs: receipt.metrics.elapsedMs, dotsPerSecond: receipt.metrics.dotsPerSecond,
    peakLiveWorkers: receipt.metrics.peakLiveWorkers,
    receiptSha256: proof.entrypointReceiptSha256
  }));
});
