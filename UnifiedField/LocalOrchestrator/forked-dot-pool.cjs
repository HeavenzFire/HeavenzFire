'use strict';

const { fork } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDurableDotState } = require('./durable-dot-state.cjs');

const WORKER_PATH = path.join(__dirname, 'forked-worker.cjs');
const WORKER_EXEC_ARGV = Object.freeze(['--max-old-space-size=8', '--max-semi-space-size=1', '--no-opt', '--jitless', '--v8-pool-size=1']);

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)].toFixed(3));
}

function parsePssBytes(status) {
  const match = /^Pss:\s+(\d+)\s+kB/m.exec(String(status));
  return match ? Number(match[1]) * 1024 : 0;
}

function selectObservedMemoryBytes(options = {}) {
  if (options.cgroupMemoryChecked) return Math.max(0, Number(options.peakCgroupMemoryBytes) || 0);
  if (options.pssMeasurementAvailable) return Math.max(0, Number(options.peakPssPlusParentRssBytes) || 0);
  return Math.max(0, Number(options.peakTotalRssBytes) || 0);
}

async function runForkedDotBatch(options = {}) {
  const dots = options.dots;
  const requestedWorkers = Number(options.workers || 1);
  const workers = Math.max(1, Math.min(256, Math.floor(requestedWorkers)));
  if (!Number.isInteger(requestedWorkers) || requestedWorkers !== workers) throw new Error('scale_workers_must_be_integer_1_to_256');
  const leaseMs = Math.max(250, Math.min(60000, Number(options.leaseMs || 3000)));
  const heartbeatMs = Math.max(25, Math.min(leaseMs / 3, Number(options.heartbeatMs || 100)));
  const maxAttempts = Math.max(2, Math.min(10, Number(options.maxAttempts || 4)));
  const spawnWaveSize = Math.max(1, Math.min(64, Math.floor(Number(options.spawnWaveSize || 16))));
  const spawnWaveIntervalMs = Math.max(0, Math.min(5000, Number(options.spawnWaveIntervalMs ?? 50)));
  const startupTimeoutMs = Math.max(1000, Math.min(300000, Number(options.startupTimeoutMs || 120000)));
  const rssGuardBytes = Math.max(256 * 1024 * 1024, Number(options.rssGuardBytes || Math.floor(3.5 * 1024 * 1024 * 1024)));
  if (!Number.isInteger(spawnWaveSize) || spawnWaveSize < 1) throw new Error('scale_spawn_wave_size_invalid');
  if (!Number.isInteger(spawnWaveIntervalMs) || spawnWaveIntervalMs < 0) throw new Error('scale_spawn_wave_interval_invalid');
  if (!Number.isInteger(startupTimeoutMs) || startupTimeoutMs < 1000) throw new Error('scale_startup_timeout_invalid');
  if (!Number.isSafeInteger(rssGuardBytes) || rssGuardBytes < 256 * 1024 * 1024) throw new Error('scale_rss_guard_invalid');
  let cgroupMemoryChecked = false;
  let cgroupMemoryBaselineBytes = 0;
  if (process.platform === 'linux') {
    try {
      const current = Number(fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8').trim());
      cgroupMemoryBaselineBytes = Number.isFinite(current) ? current : 0;
      const limitText = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
      const limit = limitText === 'max' ? Infinity : Number(limitText);
      if (Number.isFinite(limit)) {
        cgroupMemoryChecked = true;
        if (limit - current < workers * 8 * 1024 * 1024 + 256 * 1024 * 1024) throw new Error('scale_pool_memory_capacity_unavailable');
      }
    } catch (error) { if (error.message === 'scale_pool_memory_capacity_unavailable') throw error; }
    try {
      const current = Number(fs.readFileSync('/sys/fs/cgroup/pids.current', 'utf8').trim());
      const limitText = fs.readFileSync('/sys/fs/cgroup/pids.max', 'utf8').trim();
      const limit = limitText === 'max' ? Infinity : Number(limitText);
      if (Number.isFinite(limit) && limit - current < workers + 32) throw new Error('scale_pool_process_capacity_unavailable');
    } catch (error) { if (error.message === 'scale_pool_process_capacity_unavailable') throw error; }
  }
  if (!cgroupMemoryChecked && os.freemem() < workers * 8 * 1024 * 1024 + 256 * 1024 * 1024) throw new Error('scale_pool_memory_capacity_unavailable');
  const injectKills = Math.max(0, Math.min(10000, Number(options.injectKills || 0)));
  if (!Array.isArray(dots) || dots.length < 1 || dots.length > 100000) throw new Error('dots_must_be_array_1_to_100000');
  const ids = dots.map(dot => dot && dot.id);
  if (ids.some(id => typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(id)) || new Set(ids).size !== ids.length) throw new Error('dot_ids_must_be_unique_nonempty_safe_strings');
  for (const dot of dots) {
    const value = dot.value === undefined ? null : dot.value;
    if (!(value === null || ['string', 'number', 'boolean'].includes(typeof value)) ||
        (typeof value === 'string' && Buffer.byteLength(value, 'utf8') > 12000) ||
        (typeof value === 'number' && !Number.isFinite(value))) throw new Error('dot_value_invalid_or_too_large');
    const delay = dot.delayMs === undefined ? 30 : dot.delayMs;
    if (!Number.isInteger(delay) || delay < 0 || delay > 2000) throw new Error('dot_delay_invalid');
  }
  const durableState = options.stateDir ? createDurableDotState({ dir: options.stateDir }) : null;
  const restoredTerminal = durableState ? durableState.completedIds() : new Set();
  const restoredReceipts = durableState ? [...restoredTerminal].map(id => durableState.getTerminal(id)) : [];
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyDer = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const queue = dots.map((dot, index) => ({ dotId: dot.id, value: dot.value === undefined ? index : dot.value, delayMs: dot.delayMs === undefined ? 30 : dot.delayMs, attempts: durableState && durableState.get(dot.id) ? durableState.get(dot.id).attempts : 0, index })).filter(job => !restoredTerminal.has(job.dotId));
  const terminal = new Map(restoredReceipts.map(receipt => [receipt.dotId, receipt]));
  const leases = new Map();
  const workersById = new Map();
  const seenPids = new Set();
  const latencies = [];
  const startedAt = Date.now();
  let active = 0;
  let peakActive = 0;
  let killCount = 0;
  let heartbeatCount = 0;
  let staleResultMessages = 0;
  let leaseTimeoutKills = 0;
  let recoveries = 0;
  let errors = 0;
  let completed = restoredTerminal.size;
  let peakWorkerRssBytes = 0;
  let peakWorkerPssBytes = 0;
  let peakPssPlusParentRssBytes = 0;
  let pssMeasurementAvailable = false;
  let peakTotalRssBytes = 0;
  let peakCgroupMemoryBytes = 0;
  let peakLiveWorkers = 0;
  let nextWorkerId = 0;
  let spawnFailures = 0;
  let stopped = false;
  let startupReady = 0;
  let startupCompletedAt = null;
  let spawnWaveCount = 0;
  let queuedSpawns = 0;
  let currentWave = null;
  let waveDelayTimer = null;
  let startupTimer = null;
  let resolveDone;
  let rejectDone;
  const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });

  function signReceipt(receipt) {
    const body = JSON.stringify(receipt);
    const signature = crypto.sign(null, Buffer.from(body), privateKey).toString('base64');
    return { ...receipt, signature, publicKey: publicKeyDer };
  }
  function verifyReceipt(receipt) {
    const { signature, publicKey: key, ...body } = receipt;
    return crypto.verify(null, Buffer.from(JSON.stringify(body)), crypto.createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' }), Buffer.from(signature, 'base64'));
  }
  function readRssBytes(pid) {
    if (process.platform !== 'linux') return 0;
    try {
      const status = fs.readFileSync('/proc/' + pid + '/status', 'utf8');
      const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
      return match ? Number(match[1]) * 1024 : 0;
    } catch { return 0; }
  }
  function readPssBytes(pid) {
    if (process.platform !== 'linux') return 0;
    try {
      const status = fs.readFileSync('/proc/' + pid + '/smaps_rollup', 'utf8');
      return parsePssBytes(status);
      return match ? Number(match[1]) * 1024 : 0;
    } catch { return 0; }
  }
  let rssSampleCount = 0;
  function sampleRss() {
    let total = 0;
    let pss = 0;
    let pssComplete = true;
    const sampleIndex = ++rssSampleCount;
    const samplePss = startupReady < workers || sampleIndex % 10 === 0;
    for (const entry of workersById.values()) if (entry.child.pid) {
      total += readRssBytes(entry.child.pid);
      if (samplePss) {
        const workerPss = readPssBytes(entry.child.pid);
        if (workerPss > 0) pss += workerPss;
        else pssComplete = false;
      }
    }
    const parentRssBytes = process.memoryUsage().rss;
    peakWorkerRssBytes = Math.max(peakWorkerRssBytes, total);
    peakTotalRssBytes = Math.max(peakTotalRssBytes, total + parentRssBytes);
    if (samplePss && pssComplete) {
      peakWorkerPssBytes = Math.max(peakWorkerPssBytes, pss);
      peakPssPlusParentRssBytes = Math.max(peakPssPlusParentRssBytes, pss + parentRssBytes);
      pssMeasurementAvailable = true;
    }
    try {
      const currentCgroupBytes = Number(fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8').trim()) || 0;
      peakCgroupMemoryBytes = Math.max(peakCgroupMemoryBytes, Math.max(0, currentCgroupBytes - cgroupMemoryBaselineBytes));
    } catch {}
    peakLiveWorkers = Math.max(peakLiveWorkers, workersById.size);
    const observed = selectObservedMemoryBytes({ cgroupMemoryChecked, peakCgroupMemoryBytes, pssMeasurementAvailable, peakPssPlusParentRssBytes, peakTotalRssBytes });
    if (observed > rssGuardBytes && !stopped) {
      stopped = true;
      errors++;
      rejectDone(new Error('scale_pool_rss_guard_exceeded'));
      for (const entry of workersById.values()) { try { entry.child.kill('SIGKILL'); } catch {} }
    }
  }
  function maybeFinish() {
    if (completed === dots.length && active === 0 && queue.length === 0 && leases.size === 0 && !stopped) {
      stopped = true;
      for (const entry of workersById.values()) {
        if (entry.child.connected) entry.child.send({ type: 'stop' });
      }
      const receipts = [...terminal.values()];
      const elapsedMs = Date.now() - startedAt;
      const result = {
        schemaVersion: 1, requestedWorkers: workers, dotCount: dots.length,
        completed: receipts.length, uniqueReceipts: new Set(receipts.map(r => r.dotId)).size,
        verifiedReceipts: receipts.filter(verifyReceipt).length,
        pids: [...seenPids].sort((a, b) => a - b), distinctPids: seenPids.size,
        peakActiveWorkers: peakActive, killCount, recoveries, heartbeatCount, staleResultMessages, leaseTimeoutKills, errors,
        latencyMs: { p50: percentile(latencies, 0.50), p95: percentile(latencies, 0.95), max: latencies.length ? Math.max(...latencies) : null },
        elapsedMs, dotsPerSecond: Number((dots.length / Math.max(elapsedMs / 1000, 0.001)).toFixed(2)),
        startupDurationMs: startupCompletedAt === null ? null : startupCompletedAt - startedAt,
        startupReadyWorkers: startupReady, spawnWaveCount,
        startupTimeoutMs, spawnWaveSize, spawnWaveIntervalMs, rssGuardBytes,
        peakWorkerRssBytes, peakWorkerPssBytes, peakPssPlusParentRssBytes, peakTotalRssBytes, peakCgroupMemoryBytes, peakLiveWorkers, workerExecArgv: [...WORKER_EXEC_ARGV], rssMeasurement: cgroupMemoryChecked ? 'cgroup-memory.current-delta' : pssMeasurementAvailable ? 'sampled-/proc-smaps_rollup-Pss-plus-parent-RSS' : 'conservative-summed-/proc-vmRSS-plus-parent-RSS',
        receipts
      };
      resolveDone(result);
    }
  }
  function schedule(entry) {
    if (stopped || entry.busy || entry.dead || !entry.child.connected || entry.ready !== true) return;
    const job = queue.shift();
    if (!job) { maybeFinish(); return; }
    job.attempts++;
    if (job.attempts > maxAttempts) {
      errors++;
      rejectDone(new Error('dot_max_attempts_exceeded:' + job.dotId));
      return;
    }
    const leaseToken = crypto.randomUUID();
    const fencingToken = job.attempts;
    const lease = { dotId: job.dotId, leaseToken, fencingToken, workerId: entry.workerId, pid: entry.child.pid, startedAt: Date.now(), heartbeatAt: Date.now(), job };
    if (durableState) durableState.append('assigned', job.dotId, { leaseToken, fencingToken, workerId: entry.workerId, pid: entry.child.pid, attempt: job.attempts, assignedAt: lease.startedAt });
    leases.set(job.dotId, lease);
    entry.busy = true;
    entry.currentDot = job.dotId;
    active++;
    peakActive = Math.max(peakActive, active);
    const injectThisKill = killCount < injectKills && job.attempts === 1 && job.index < injectKills;
    try { entry.child.send({ type: 'run', job: { dotId: job.dotId, value: job.value, delayMs: injectThisKill ? Math.max(job.delayMs, 1000) : job.delayMs, leaseToken, fencingToken } }); }
    catch { leases.delete(job.dotId); entry.busy = false; entry.currentDot = null; active = Math.max(0, active - 1); queue.unshift(job); try { entry.child.kill('SIGKILL'); } catch {} }
    if (injectThisKill) lease.injectKill = true;
  }
  function markWaveSettled(entry) {
    if (!entry.wave || entry.waveSettled) return;
    entry.waveSettled = true;
    entry.wave.remaining--;
    if (entry.wave.remaining === 0 && currentWave === entry.wave) {
      currentWave = null;
      waveDelayTimer = setTimeout(pumpSpawnWaves, spawnWaveIntervalMs);
      waveDelayTimer.unref();
    }
  }
  function pumpSpawnWaves() {
    if (stopped || currentWave || queuedSpawns < 1) return;
    const count = Math.min(spawnWaveSize, queuedSpawns);
    queuedSpawns -= count;
    spawnWaveCount++;
    const wave = { remaining: count };
    currentWave = wave;
    for (let i = 0; i < count; i++) spawnOne(wave);
  }
  function queueSpawn() {
    if (stopped) return;
    queuedSpawns++;
    pumpSpawnWaves();
  }
  function spawnOne(wave) {
    if (stopped) { wave.remaining--; return; }
    const workerId = 'dot-worker-' + (++nextWorkerId);
    let child;
    try { child = fork(WORKER_PATH, [], {
      env: { ...process.env, HF_DOT_WORKER_ID: workerId, HF_DOT_HEARTBEAT_MS: String(heartbeatMs) },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: WORKER_EXEC_ARGV
    }); } catch (error) {
      spawnFailures++; errors++;
      wave.remaining--;
      if (wave.remaining === 0 && currentWave === wave) {
        currentWave = null;
        waveDelayTimer = setTimeout(pumpSpawnWaves, spawnWaveIntervalMs);
        waveDelayTimer.unref();
      }
      if (spawnFailures >= 8) {
        stopped = true;
        rejectDone(new Error('scale_pool_worker_spawn_failed:' + String(error.code || error.message)));
      } else {
        setTimeout(queueSpawn, 50 * spawnFailures).unref();
      }
      return;
    }
    const entry = { workerId, child, ready: false, busy: false, dead: false, currentDot: null, wave, waveSettled: false };
    workersById.set(workerId, entry);
    if (child.pid) seenPids.add(child.pid);
    child.on('error', () => { entry.dead = true; });
    child.on('message', message => {
      if (!message || typeof message !== 'object' || Array.isArray(message) || message.workerId !== workerId || typeof message.type !== 'string') return;
      if (message.type === 'ready') {
        entry.ready = true;
        startupReady++;
        markWaveSettled(entry);
        if (startupReady >= workers && startupCompletedAt === null) {
          startupCompletedAt = Date.now();
          if (startupTimer) clearTimeout(startupTimer);
        }
        schedule(entry);
        return;
      }
      if (message.type === 'heartbeat') {
        const lease = leases.get(message.dotId);
        if (lease && lease.leaseToken === message.leaseToken && lease.fencingToken === message.fencingToken && lease.workerId === workerId) { lease.heartbeatAt = Date.now(); heartbeatCount++; }
        return;
      }
      if (message.type === 'started') {
        const lease = leases.get(message.dotId);
        if (lease && lease.leaseToken === message.leaseToken && lease.injectKill && killCount < injectKills) {
          killCount++;
          child.kill('SIGKILL');
        }
        return;
      }
      if (message.type === 'result') {
        if (!message.result || typeof message.result !== 'object' || Array.isArray(message.result) ||
            message.result.dotId !== message.dotId ||
            message.result.checksum !== String(message.dotId) + ':' + String(message.result.value) ||
            Buffer.byteLength(JSON.stringify(message.result)) > 16384) { staleResultMessages++; return; }
        const lease = leases.get(message.dotId);
        if (!lease || lease.leaseToken !== message.leaseToken || lease.fencingToken !== message.fencingToken || lease.workerId !== workerId || terminal.has(message.dotId)) { staleResultMessages++; return; }
        const finishedAt = Date.now();
        const latencyMs = finishedAt - lease.startedAt;
        latencies.push(latencyMs);
        const receipt = signReceipt({ dotId: message.dotId, outcome: 'completed', fencingToken: lease.fencingToken, attempt: lease.job.attempts, workerId, pid: child.pid, startedAt: lease.startedAt, finishedAt, latencyMs, resultSha256: crypto.createHash('sha256').update(JSON.stringify(message.result)).digest('hex') });
        if (!verifyReceipt(receipt)) { errors++; rejectDone(new Error('receipt_signature_invalid')); return; }
        if (durableState) durableState.append('completed', message.dotId, { receipt });
        terminal.set(message.dotId, receipt);
        leases.delete(message.dotId);
        entry.busy = false; entry.currentDot = null; active = Math.max(0, active - 1); completed++;
        schedule(entry); maybeFinish();
      }
      if (message.type === 'idle' && !entry.busy) schedule(entry);
    });
    child.on('exit', () => {
      entry.dead = true;
      markWaveSettled(entry);
      if (entry.busy && entry.currentDot) {
        const lease = leases.get(entry.currentDot);
        if (lease && lease.workerId === workerId) {
          leases.delete(entry.currentDot);
          active = Math.max(0, active - 1);
          if (!terminal.has(entry.currentDot)) { if (!stopped && durableState) durableState.append('requeued', entry.currentDot, { reason: 'worker_exit', previousLeaseToken: lease.leaseToken }); queue.unshift(lease.job); recoveries++; }
        }
      }
      workersById.delete(workerId);
      if (!stopped && (completed < dots.length || queue.length || leases.size)) queueSpawn();
      maybeFinish();
    });
  }
  const rssTimer = setInterval(sampleRss, 100);
  const leaseTimer = setInterval(() => {
    const now = Date.now();
    for (const [dotId, lease] of leases) {
      if (now - lease.heartbeatAt <= leaseMs) continue;
      const entry = workersById.get(lease.workerId);
      if (entry && !entry.dead) { leaseTimeoutKills++; entry.child.kill('SIGKILL'); }
    }
  }, Math.max(50, Math.floor(leaseMs / 3)));
  leaseTimer.unref();
  startupTimer = setTimeout(() => {
    if (startupReady < workers && !stopped) {
      stopped = true;
      errors++;
      rejectDone(new Error('scale_pool_startup_timeout'));
      for (const entry of workersById.values()) { try { entry.child.kill('SIGKILL'); } catch {} }
    }
  }, startupTimeoutMs);
  startupTimer.unref();
  queuedSpawns = workers;
  pumpSpawnWaves();
  try {
    const result = await done;
    clearInterval(leaseTimer);
    clearInterval(rssTimer);
    if (startupTimer) clearTimeout(startupTimer);
    if (waveDelayTimer) clearTimeout(waveDelayTimer);
    sampleRss();
    await Promise.all([...workersById.values()].map(entry => new Promise(resolve => {
      if (entry.dead || entry.child.exitCode !== null) return resolve();
      const timer = setTimeout(() => { try { entry.child.kill('SIGKILL'); } catch {} resolve(); }, 1000);
      entry.child.once('exit', () => { clearTimeout(timer); resolve(); });
    })));
    if (durableState) { durableState.snapshot(); durableState.close(); }
    return result;
  } catch (error) {
    clearInterval(leaseTimer);
    clearInterval(rssTimer);
    if (startupTimer) clearTimeout(startupTimer);
    if (waveDelayTimer) clearTimeout(waveDelayTimer);
    const children = [...workersById.values()].map(entry => entry.child);
    for (const child of children) { try { child.kill('SIGKILL'); } catch {} }
    await Promise.all(children.map(child => new Promise(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      const timer = setTimeout(resolve, 10000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    })));
    if (durableState) {
      try { durableState.snapshot(); }
      finally { durableState.close(); }
    }
    throw error;
  }
}

module.exports = { runForkedDotBatch, parsePssBytes, selectObservedMemoryBytes };
