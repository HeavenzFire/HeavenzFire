'use strict';

// Process-level pilot for the existing durable lease registry.
// Every worker is a separate Node.js process and may execute only the
// locally registered sha256.v1 handler. Task payloads are data, never code.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createWorkerLeaseRegistry } = require('../LocalOrchestrator/worker-lease-registry.cjs');
const { createHostResourceAdmission } = require('../LocalOrchestrator/resource-admission.cjs');
const { runSandboxedWorkerTask } = require('../MicroSandbox/sandboxed-worker-adapter.cjs');

const CAPABILITY = 'compute.sha256';
const HANDLER = 'sha256.v1';
const MAX_WORKERS = 100;
const MAX_TASKS = 10000;
const MAX_ITERATIONS = 100000;

function sha(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)].toFixed(3));
}
function appendEvent(file, event) {
  fs.appendFileSync(file, JSON.stringify({ ...event, at: Date.now() }) + '\n', { encoding: 'utf8', mode: 0o600 });
}
function runLocalHandler(payload) {
  if (!payload || payload.handler !== HANDLER || typeof payload.seed !== 'string' ||
      !Number.isSafeInteger(payload.iterations) || payload.iterations < 1 ||
      payload.iterations > MAX_ITERATIONS) throw new Error('local_handler_payload_invalid');
  let value = payload.seed;
  for (let i = 0; i < payload.iterations; i++) value = sha(value + ':' + i);
  return value;
}
async function workerMain(args) {
  const [eventLog, outputDir, workerId, taskCountText, leaseMsText] = args;
  const taskCount = Number(taskCountText), leaseMs = Number(leaseMsText);
  const registry = createWorkerLeaseRegistry({
    eventLogPath: eventLog, leaseMs, workerStaleMs: Math.max(leaseMs * 2, 120000),
    lockTimeoutMs: 20000,
    admission: createHostResourceAdmission()
  });
  registry.registerWorker({ workerId, role: 'local-compute', backend: 'node-process', capabilities: [CAPABILITY], metadata: { pilot: 'g6-process-pilot-v1' } });
  let idleBackoffMs = 5;
  let lastCompletionCheckAt = 0;
  for (;;) {
    const claim = registry.claimTask({ workerId, leaseMs });
    if (!claim.task) {
      const now = Date.now();
      if (now - lastCompletionCheckAt >= 500) {
        const snapshot = registry.snapshot();
        lastCompletionCheckAt = now;
        if (snapshot.counts.completedTasks + snapshot.counts.failedTasks >= taskCount) break;
      }
      await delay(idleBackoffMs);
      idleBackoffMs = Math.min(250, idleBackoffMs * 2);
      continue;
    }
    idleBackoffMs = 5;
    const task = claim.task, token = claim.leaseToken;
    appendEvent(eventLog + '.measure', { type: 'handler_start', taskId: task.taskId, workerId });
    try {
      const payload = JSON.parse(task.goal);
      const sandboxImage = process.env.HF_MICROSANDBOX_IMAGE || '';
      let output, outputSha256, isolation = null;
      const status = sandboxImage ? 'sandboxed_worker_completed' : 'local_handler_completed';
      if (sandboxImage) {
        const result = await runSandboxedWorkerTask({ image: sandboxImage, task: {
          schema: 'heavenzfire.worker-task.v1', taskId: task.taskId,
          handler: payload.handler, seed: payload.seed, iterations: payload.iterations
        } });
        output = result.output;
        outputSha256 = result.outputSha256;
        isolation = result.isolation;
      } else {
        output = runLocalHandler(payload);
        outputSha256 = sha(output);
      }
      const taskPayloadSha256 = sha(task.goal);
      const record = {
        schema: 'heavenzfire.g6-pilot-evidence.v1', taskId: task.taskId,
        workerId, handler: payload.handler, iterations: payload.iterations,
        taskPayloadSha256, output, outputSha256, status, isolation
      };
      await fs.promises.mkdir(outputDir, { recursive: true });
      const target = path.join(outputDir, task.taskId + '.json');
      const temporary = target + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(temporary, JSON.stringify(record) + '\n', { mode: 0o600, flag: 'wx' });
      await fs.promises.rename(temporary, target);
      registry.completeTask({ workerId, taskId: task.taskId, leaseToken: token, outputSha256, evidenceRef: path.basename(target) });
      appendEvent(eventLog + '.measure', { type: 'handler_finish', taskId: task.taskId, workerId, outputSha256 });
    } catch (error) {
      try { registry.failTask({ workerId, taskId: task.taskId, leaseToken: token, reason: String(error.message || error).slice(0, 300), retryable: false }); } catch {}
      appendEvent(eventLog + '.measure', { type: 'handler_error', taskId: task.taskId, workerId });
      process.stderr.write('HANDLER_FAILED=' + String(error.message || error).slice(0, 200) + '\n');
    }
  }
  process.stdout.write('WORKER_DONE=' + workerId + '\n');
}

async function runPilot({ workers, tasks, iterations = 64, timeoutMs = 120000, rootDir } = {}) {
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > MAX_WORKERS) throw new RangeError('workers_must_be_1_to_100');
  if (!Number.isSafeInteger(tasks) || tasks < workers || tasks > MAX_TASKS) throw new RangeError('tasks_must_be_workers_to_10000');
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) throw new RangeError('iterations_invalid');
  const ownedDir = !rootDir;
  const dir = rootDir ? path.resolve(rootDir) : fs.mkdtempSync(path.join(os.tmpdir(), 'hf-g6-pilot-'));
  fs.mkdirSync(dir, { recursive: true });
  const eventLog = path.join(dir, 'worker-leases.jsonl');
  const outputDir = path.join(dir, 'evidence');
  const registry = createWorkerLeaseRegistry({ eventLogPath: eventLog, leaseMs: 60000, workerStaleMs: 120000, lockTimeoutMs: 20000, admission: createHostResourceAdmission() });
  for (let i = 0; i < tasks; i++) {
    const taskId = 'g6-task-' + String(i + 1).padStart(6, '0');
    const goal = JSON.stringify({ handler: HANDLER, seed: 'g6-seed-' + i, iterations });
    registry.enqueueTask({ taskId, goal, requiredCapabilities: [CAPABILITY], maxAttempts: 1 });
  }
  const children = [];
  const started = process.hrtime.bigint();
  let timeout;
  try {
    for (let i = 0; i < workers; i++) {
      const workerId = 'g6-worker-' + String(i + 1).padStart(3, '0');
      const child = spawn(process.execPath, [__filename, '--worker', eventLog, outputDir, workerId, String(tasks), '60000'], {
        stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true
      });
      child.stderr.resume();
      children.push({ child, workerId });
      await delay(3);
    }
    const all = Promise.all(children.map(({ child, workerId }) => new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => code === 0 ? resolve({ workerId, code }) : reject(new Error('worker_exit:' + workerId + ':' + code + ':' + signal)));
    })));
    timeout = setTimeout(() => { for (const item of children) item.child.kill(); }, timeoutMs);
    await all;
  } catch (error) {
    for (const item of children) item.child.kill();
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  const snapshot = registry.snapshot();
  const measured = fs.existsSync(eventLog + '.measure')
    ? fs.readFileSync(eventLog + '.measure', 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
    : [];
  let active = 0, peakConcurrency = 0;
  const starts = new Map(), durations = [], queueWaits = [];
  const taskById = new Map(snapshot.tasks.map(task => [task.taskId, task]));
  for (const event of measured) {
    if (event.type === 'handler_start') {
      active++; peakConcurrency = Math.max(peakConcurrency, active); starts.set(event.taskId, event.at);
      const task = taskById.get(event.taskId);
      if (task) queueWaits.push(event.at - Date.parse(task.createdAt));
    } else if (event.type === 'handler_finish') {
      active = Math.max(0, active - 1);
      const start = starts.get(event.taskId);
      if (start !== undefined) durations.push(event.at - start);
    }
  }
  const evidenceNames = fs.existsSync(outputDir) ? fs.readdirSync(outputDir).filter(name => name.endsWith('.json')) : [];
  const evidenceRecords = evidenceNames.map(name => JSON.parse(fs.readFileSync(path.join(outputDir, name), 'utf8')));
  const sandboxed = Boolean(process.env.HF_MICROSANDBOX_IMAGE);
  const expectedStatus = sandboxed ? 'sandboxed_worker_completed' : 'local_handler_completed';
  const evidenceIntegrity = evidenceRecords.length === tasks && evidenceRecords.every(record => {
    const task = taskById.get(record.taskId);
    return task && task.status === 'completed' && record.status === expectedStatus &&
      (!sandboxed || record.isolation === 'docker-container-network-disabled-readonly-staged-workspace') &&
      record.taskPayloadSha256 === sha(task.goal) && record.handler === HANDLER &&
      record.outputSha256 === sha(record.output) && task.result && task.result.outputSha256 === record.outputSha256;
  });
  const startIds = measured.filter(event => event.type === 'handler_start').map(event => event.taskId);
  const finishIds = measured.filter(event => event.type === 'handler_finish').map(event => event.taskId);
  const measurementIntegrity = startIds.length === tasks && finishIds.length === tasks &&
    new Set(startIds).size === tasks && new Set(finishIds).size === tasks &&
    startIds.every(taskId => finishIds.includes(taskId));
  const result = {
    schema: 'heavenzfire.g6-pilot-result.v1', workers, tasks, handler: HANDLER, iterationsPerTask: iterations,
    executionMode: sandboxed ? 'docker-microsandbox' : 'host-process',
    elapsedMs: Number(elapsedMs.toFixed(3)), throughputTasksPerSecond: Number((snapshot.counts.completedTasks / (elapsedMs / 1000)).toFixed(3)),
    peakConcurrentHandlers: peakConcurrency, queueWaitMs: { p50: percentile(queueWaits, 0.50), p95: percentile(queueWaits, 0.95) },
    workerServiceDurationMs: { p50: percentile(durations, 0.50), p95: percentile(durations, 0.95) },
    counts: snapshot.counts, eventCount: snapshot.eventCount, evidenceFiles: evidenceNames.length,
    registeredWorkers: snapshot.counts.registeredWorkers, evidenceIntegrity, measurementIntegrity,
    integrity: registry.verify().ok, processCount: children.length
  };
  if (result.counts.completedTasks !== tasks || result.counts.failedTasks !== 0 ||
      result.evidenceFiles !== tasks || !result.evidenceIntegrity || !result.measurementIntegrity ||
      result.registeredWorkers !== workers || !result.integrity) {
    throw Object.assign(new Error('pilot_acceptance_failed'), { result });
  }
  if (ownedDir) fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

async function main() {
  if (process.argv[2] === '--worker') return workerMain(process.argv.slice(3));
  const workers = Number(process.argv[2] || 10);
  const tasks = Number(process.argv[3] || workers * 4);
  const iterations = Number(process.argv[4] || 64);
  const result = await runPilot({ workers, tasks, iterations });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}
if (require.main === module) main().catch(error => {
  process.stderr.write(String(error.stack || error) + '\n');
  if (error.result) process.stderr.write(JSON.stringify(error.result, null, 2) + '\n');
  process.exitCode = 1;
});
module.exports = { runPilot, runLocalHandler, HANDLER, CAPABILITY };
