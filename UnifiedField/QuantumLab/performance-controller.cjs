'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const DEFAULT_HEALTH_URL = process.env.HF_PERF_HEALTH_URL || 'http://127.0.0.1:18797/health';
const DEFAULT_TASKS_URL = process.env.HF_PERF_TASKS_URL || 'http://127.0.0.1:18797/api/tasks';
const DEFAULT_INTERVAL_MS = Math.max(10000, Number(process.env.HF_PERF_INTERVAL_MS || 30000));
const DEFAULT_LEDGER = process.env.HF_PERF_LEDGER ||
  path.join(process.env.LOCALAPPDATA || os.homedir(), 'HeavenzFire', 'UnifiedField', 'state', 'performance-observations.jsonl');

function cpuSnapshot(cpus = os.cpus()) {
  return cpus.reduce((snapshot, cpu) => {
    const t = cpu.times;
    snapshot.total += t.user + t.nice + t.sys + t.idle + t.irq;
    snapshot.idle += t.idle;
    return snapshot;
  }, { total: 0, idle: 0 });
}

function cpuUsage(previous, current) {
  if (!previous || !current || !Number.isFinite(previous.total) ||
      !Number.isFinite(previous.idle) || !Number.isFinite(current.total) ||
      !Number.isFinite(current.idle)) return null;
  const totalDelta = current.total - previous.total;
  const idleDelta = current.idle - previous.idle;
  if (totalDelta <= 0 || idleDelta < 0) return null;
  return Math.max(0, Math.min(100, 100 * (1 - idleDelta / totalDelta)));
}

function evaluatePerformance(sample) {
  const actions = [];
  const free = sample.memory.freeBytes;
  if (free < 512 * 1024 * 1024) actions.push('pause_new_admissions_until_memory_recovers');
  else if (free < 1024 * 1024 * 1024) actions.push('hold_concurrency_at_one');
  if (sample.orchestrator.activeRuns > 0) actions.push('respect_active_run_lock');
  if (sample.orchestrator.authConfigured !== true) actions.push('hold_admissions_auth_not_configured');
  if (sample.orchestrator.approvalVerifierConfigured !== true) actions.push('hold_admissions_approval_verifier_missing');
  if (sample.orchestrator.modelAssignments !== sample.orchestrator.roles) actions.push('hold_admissions_incomplete_role_model_routing');
  if (sample.tasks.approvedOlderThan30s > 0 && sample.orchestrator.activeRuns === 0) {
    actions.push('investigate_stale_approved_tasks');
  }
  if (sample.cpu.percent !== null && sample.cpu.percent > 90) actions.push('defer_nonessential_refinement');
  if (actions.length === 0) actions.push('observe_baseline_no_tuning_change');
  return {
    actions,
    autoTuningApplied: false,
    reason: 'observe_measure_propose; no runtime limits or protected controls are changed automatically'
  };
}

async function getJson(url, timeoutMs = 0) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname) || parsed.username || parsed.password) {
    throw new Error('performance_controller_requires_http_loopback_without_credentials');
  }
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const headers = { accept: 'application/json' };
  const token = process.env.HF_ORCHESTRATOR_BEARER_TOKEN;
  if (token) headers.authorization = 'Bearer ' + token;
  const started = Date.now();
  try {
    const response = await fetch(url, { signal: controller ? controller.signal : undefined, headers });
    if (!response.ok) throw new Error('http_' + response.status);
    return { data: await response.json(), latencyMs: Date.now() - started };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function collectObservation(options = {}) {
  const healthUrl = options.healthUrl || DEFAULT_HEALTH_URL;
  const tasksUrl = options.tasksUrl || DEFAULT_TASKS_URL;
  const memory = options.memory || { freeBytes: os.freemem(), totalBytes: os.totalmem() };
  const rssBytes = options.rssBytes ?? process.memoryUsage().rss;
  const cpuBefore = cpuSnapshot();
  const [healthResult, tasksResult] = await Promise.all([
    getJson(healthUrl, options.timeoutMs === undefined ? 0 : options.timeoutMs),
    getJson(tasksUrl, options.timeoutMs === undefined ? 0 : options.timeoutMs)
  ]);
  await new Promise(resolve => setTimeout(resolve, 500));
  const measuredCpuPercent = cpuUsage(cpuBefore, cpuSnapshot());
  const tasks = Array.isArray(tasksResult.data.tasks) ? tasksResult.data.tasks : [];
  const now = Date.now();
  const approvedOlderThan30s = tasks.filter(task =>
    task.state === 'approved' && Number.isFinite(Date.parse(task.updatedAt)) &&
    now - Date.parse(task.updatedAt) > 30000
  ).length;
  const health = healthResult.data;
  if (health.service !== 'heavenzfire-local-16-agent-orchestrator' ||
      !['127.0.0.1', '::1', 'localhost'].includes(health.bind)) {
    throw new Error('unexpected_orchestrator_identity_or_bind');
  }
  return {
    timestamp: new Date(now).toISOString(),
    memory: { freeBytes: memory.freeBytes, totalBytes: memory.totalBytes, processRssBytes: rssBytes },
    cpu: { percent: options.cpuPercent ?? measuredCpuPercent },
    orchestrator: {
      bind: health.bind, port: health.port, activeRuns: health.activeRuns,
      maxParallel: health.maxParallel, roles: health.agentRoles,
      model: health.model, provider: health.provider, runtimeUrl: health.runtimeUrl,
      execution: health.execution, authConfigured: health.authConfigured,
      approvalVerifierConfigured: health.approvalVerifierConfigured,
      modelAssignments: health.modelAssignments, activeModelCount: health.activeModelCount,
      activeModels: health.activeModels, activeModelPolicy: health.activeModelPolicy,
      timeoutPolicy: health.timeoutPolicy
    },
    probes: { healthLatencyMs: healthResult.latencyMs, taskListLatencyMs: tasksResult.latencyMs },
    tasks: {
      total: tasks.length,
      approved: tasks.filter(task => task.state === 'approved').length,
      running: tasks.filter(task => task.state === 'running').length,
      reviewRequired: tasks.filter(task => task.state === 'review_required').length,
      failed: tasks.filter(task => task.state === 'failed').length,
      approvedOlderThan30s
    }
  };
}

function appendHashChainedRecord(filePath, observation, previousHash) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = { schema: 1, previousHash: previousHash || 'GENESIS', observation };
  const hash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const record = { ...payload, hash };
  const fd = fs.openSync(filePath, 'a');
  try { fs.writeSync(fd, JSON.stringify(record) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  return hash;
}

function readLastHash(filePath) {
  if (!fs.existsSync(filePath)) return 'GENESIS';
  const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return 'GENESIS';
  const last = JSON.parse(lines[lines.length - 1]);
  return typeof last.hash === 'string' ? last.hash : 'GENESIS';
}

async function runCycle(options = {}) {
  const observation = await collectObservation(options);
  observation.performancePolicy = evaluatePerformance(observation);
  const ledgerPath = options.ledgerPath || DEFAULT_LEDGER;
  const hash = appendHashChainedRecord(ledgerPath, observation, readLastHash(ledgerPath));
  return { observation, ledgerHash: hash };
}

async function main() {
  const once = process.argv.includes('--once');
  let stopping = false;
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });
  process.stdout.write(JSON.stringify({ event: 'performance_controller_started', intervalMs: DEFAULT_INTERVAL_MS, healthUrl: DEFAULT_HEALTH_URL, automaticTuning: false }) + '\n');
  do {
    try {
      const result = await runCycle();
      process.stdout.write(JSON.stringify({ event: 'performance_observation', timestamp: result.observation.timestamp, memoryFreeMiB: Math.round(result.observation.memory.freeBytes / 1048576), cpuPercent: result.observation.cpu.percent, activeRuns: result.observation.orchestrator.activeRuns, maxParallel: result.observation.orchestrator.maxParallel, actions: result.observation.performancePolicy.actions, ledgerHash: result.ledgerHash }) + '\n');
    } catch (error) {
      process.stderr.write(JSON.stringify({ event: 'performance_observation_failed', error: String(error.message || error).slice(0, 240) }) + '\n');
    }
    if (once || stopping) break;
    await new Promise(resolve => setTimeout(resolve, DEFAULT_INTERVAL_MS));
  } while (!stopping);
}

if (require.main === module) main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });

module.exports = { cpuSnapshot, cpuUsage, evaluatePerformance, collectObservation, appendHashChainedRecord, readLastHash, runCycle };
