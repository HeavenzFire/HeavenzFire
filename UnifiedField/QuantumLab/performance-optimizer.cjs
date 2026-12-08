'use strict';

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const DEFAULT_INTERVAL_MS = 30000;
const DEFAULT_HEALTH_URL = 'http://127.0.0.1:18799/health';
const GIB = 1024 ** 3;

function classifyMemory(freeBytes, totalBytes) {
  const freeGiB = freeBytes / GIB;
  const freeRatio = totalBytes > 0 ? freeBytes / totalBytes : 0;
  if (freeGiB < 0.5 || freeRatio < 0.05) {
    return { pressure: 'critical', recommendedConcurrencyCap: 1, pauseNonessentialWork: true };
  }
  if (freeGiB < 1) {
    return { pressure: 'high', recommendedConcurrencyCap: 1, pauseNonessentialWork: true };
  }
  if (freeGiB < 2 || freeRatio < 0.12) {
    return { pressure: 'elevated', recommendedConcurrencyCap: 1, pauseNonessentialWork: false };
  }
  return { pressure: 'normal', recommendedConcurrencyCap: 2, pauseNonessentialWork: false };
}

function cpuSnapshot(cpus = os.cpus()) {
  return cpus.map((cpu) => {
    const times = cpu.times;
    const total = Object.values(times).reduce((sum, value) => sum + value, 0);
    return { idle: times.idle, total };
  });
}

function cpuPercent(previous, current) {
  if (!Array.isArray(previous) || !Array.isArray(current) || previous.length !== current.length || !current.length) return null;
  let idle = 0;
  let total = 0;
  for (let i = 0; i < current.length; i += 1) {
    const deltaIdle = current[i].idle - previous[i].idle;
    const deltaTotal = current[i].total - previous[i].total;
    if (deltaTotal < 0 || deltaIdle < 0) return null;
    idle += deltaIdle;
    total += deltaTotal;
  }
  return total > 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : null;
}

function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function analyzeWindow(samples) {
  const recent = samples.slice(-20);
  const latencies = recent.map((s) => s.orchestrator && s.orchestrator.latencyMs).filter(Number.isFinite);
  const errors = recent.filter((s) => !s.orchestrator || s.orchestrator.ok !== true).length;
  return {
    sampleCount: recent.length,
    orchestratorP95Ms: percentile(latencies, 0.95),
    orchestratorErrorRate: recent.length ? errors / recent.length : 0
  };
}

function recommend(sample, windowStats) {
  const actions = [];
  if (sample.memory.pressure === 'critical' || sample.memory.pressure === 'high') {
    actions.push({ action: 'throttle_admission', targetConcurrency: 1, reason: 'Low available physical memory' });
    actions.push({ action: 'pause_refinement', reason: 'Preserve host responsiveness under memory pressure' });
  } else if (sample.memory.pressure === 'elevated') {
    actions.push({ action: 'cap_admission', targetConcurrency: 1, reason: 'Available memory is below the normal operating band' });
  }
  if (windowStats.orchestratorErrorRate >= 0.2 && windowStats.sampleCount >= 5) {
    actions.push({ action: 'investigate_orchestrator_errors', reason: 'At least 20% of recent health probes failed' });
  }
  if (windowStats.orchestratorP95Ms !== null && windowStats.orchestratorP95Ms > 1500) {
    actions.push({ action: 'investigate_latency', reason: 'Orchestrator health p95 exceeded 1500 ms' });
  }
  if (!actions.length) actions.push({ action: 'maintain_current_configuration', reason: 'No threshold breach detected' });
  return actions;
}

function getLoopbackHealth(urlString, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let url;
    try { url = new URL(urlString); } catch { resolve({ ok: false, error: 'invalid_url' }); return; }
    if (url.protocol !== 'http:' || !['127.0.0.1', '::1', 'localhost'].includes(url.hostname)) {
      resolve({ ok: false, error: 'non_loopback_endpoint_rejected' });
      return;
    }
    const started = process.hrtime.bigint();
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      res.on('end', () => resolve({
        ok: res.statusCode >= 200 && res.statusCode < 300,
        statusCode: res.statusCode,
        latencyMs: Number(process.hrtime.bigint() - started) / 1e6
      }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (error) => resolve({ ok: false, error: error.code || error.message, latencyMs: Number(process.hrtime.bigint() - started) / 1e6 }));
  });
}

async function collectSample(previousCpu, healthUrl = DEFAULT_HEALTH_URL) {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const currentCpu = cpuSnapshot();
  const health = await getLoopbackHealth(healthUrl);
  return {
    timestamp: new Date().toISOString(),
    host: { platform: process.platform, arch: process.arch, cpuCount: os.cpus().length, cpuPercent: previousCpu ? cpuPercent(previousCpu, currentCpu) : null },
    memory: {
      totalBytes, freeBytes, usedBytes: totalBytes - freeBytes,
      freeGiB: Number((freeBytes / GIB).toFixed(3)),
      processRssBytes: process.memoryUsage().rss,
      ...classifyMemory(freeBytes, totalBytes)
    },
    orchestrator: health
  };
}

function appendRecord(filePath, record) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(record) + '\n', { encoding: 'utf8', flag: 'a' });
}

async function run() {
  const intervalMs = Math.max(10000, Number(process.env.HF_PERF_INTERVAL_MS) || DEFAULT_INTERVAL_MS);
  const healthUrl = process.env.HF_PERF_HEALTH_URL || DEFAULT_HEALTH_URL;
  const stateDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'HeavenzFire', 'UnifiedField', 'state')
    : path.join(os.homedir(), '.heavenzfire', 'state');
  const ledgerPath = path.join(stateDir, 'performance-optimizer.jsonl');
  let previousCpu = null;
  let samples = [];
  let busy = false;
  let stopping = false;

  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });

  console.log(JSON.stringify({ event: 'performance_optimizer_started', intervalMs, healthUrl, ledgerPath, automaticTuning: false }));
  while (!stopping) {
    if (!busy) {
      busy = true;
      try {
        const sample = await collectSample(previousCpu, healthUrl);
        previousCpu = cpuSnapshot();
        samples.push(sample);
        if (samples.length > 20) samples = samples.slice(-20);
        const windowStats = analyzeWindow(samples);
        const record = { event: 'performance_sample', sample, window: windowStats, recommendations: recommend(sample, windowStats), automaticChangesApplied: 0 };
        appendRecord(ledgerPath, record);
        console.log(JSON.stringify({ event: record.event, timestamp: sample.timestamp, freeGiB: sample.memory.freeGiB, memoryPressure: sample.memory.pressure, cpuPercent: sample.host.cpuPercent, orchestratorOk: sample.orchestrator.ok, orchestratorLatencyMs: sample.orchestrator.latencyMs ?? null, recommendations: record.recommendations }));
      } catch (error) {
        console.error(JSON.stringify({ event: 'performance_sample_error', message: error.message }));
      } finally {
        busy = false;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  console.log(JSON.stringify({ event: 'performance_optimizer_stopped' }));
}

if (require.main === module) run();

module.exports = { classifyMemory, cpuSnapshot, cpuPercent, percentile, analyzeWindow, recommend, getLoopbackHealth, collectSample, appendRecord };
