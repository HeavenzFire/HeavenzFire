'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { NodlinkNetwork, createRoleTopology } = require('./nodlink-network.cjs');

function parseJsonOutput(stdout, command) {
  try { return JSON.parse(stdout); }
  catch { throw new Error('invalid_json_from_' + command); }
}

function runProcess(executable, args, options = {}) {
  const timeoutMs = options.timeoutMs ?? 30000;
  const cwd = options.cwd || process.cwd();
  const maxOutputBytes = options.maxOutputBytes ?? 4 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...(options.env || {}) }
    });
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('process_timeout:' + executable));
    }, timeoutMs);
    const append = (target, chunk) => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          child.kill();
          reject(new Error('process_output_limit_exceeded'));
        }
        return;
      }
      if (target === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', chunk => append('stdout', chunk));
    child.stderr.on('data', chunk => append('stderr', chunk));
    child.on('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const detail = stderr.trim().slice(0, 2000) || ('exit_code_' + code);
        reject(new Error('process_failed:' + executable + ':' + detail));
      } else resolve({ stdout, stderr, code });
    });
  });
}

class QuantumOrchestratorBridge {
  constructor(options = {}) {
    this.root = path.resolve(options.root || __dirname);
    this.python = options.pythonExecutable || process.env.HF_PYTHON_EXECUTABLE || 'python';
    this.registryScript = path.resolve(options.registryScriptPath || path.join(this.root, 'coordination', 'shared_registry.py'));
    this.registryRoot = path.resolve(options.registryRoot || path.join(this.root, 'coordination', 'state'));
    this.quantumOutput = path.resolve(options.quantumOutput || path.join(this.root, 'quantum', 'results'));
    this.roles = options.roles || [];
    const initial = createRoleTopology(this.roles);
    this.network = options.network || new NodlinkNetwork({
      statePath: options.topologyStatePath || path.join(this.root, 'data', 'nodlink-network.json'),
      initial,
      lockTimeoutMs: options.lockTimeoutMs
    });
    this.leaseSeconds = options.leaseSeconds ?? 90;
    if (!Number.isInteger(this.leaseSeconds) || this.leaseSeconds < 15 || this.leaseSeconds > 3600) {
      throw new RangeError('leaseSeconds must be 15..3600');
    }
  }

  health() {
    const state = this.network.snapshot();
    return {
      enabled: true,
      schema: state.schema,
      revision: state.revision,
      nodeCount: state.nodes.length,
      nodlinkCount: state.links.length,
      braidLanes: ['inner', 'middle', 'outer'],
      sharedRegistry: {
        scriptAvailable: fs.existsSync(this.registryScript),
        root: this.registryRoot,
        leaseSeconds: this.leaseSeconds
      },
      quantumPackageAvailable: fs.existsSync(path.join(this.root, 'quantum', '__main__.py')),
      executionMode: 'local-process-bridge'
    };
  }

  snapshot() { return this.network.snapshot(); }
  rodinPlan(options) { return this.network.rodinPlan(options); }
  setValve(linkId, end, valve, open) { return this.network.setValve(linkId, end, valve, open); }
  route(from, to, options) { return this.network.route(from, to, options); }
  planRoleDag(roles = this.roles) { return this.network.planRoleDag(roles); }

  async _registry(command, args, timeoutMs = 15000) {
    if (!fs.existsSync(this.registryScript)) throw new Error('shared_registry_script_missing');
    const result = await runProcess(this.python, [
      this.registryScript, '--root', this.registryRoot, command, ...args
    ], { cwd: this.root, timeoutMs, maxOutputBytes: 1024 * 1024 });
    return parseJsonOutput(result.stdout, 'shared_registry_' + command);
  }

  async claimTask({ taskId, goal, owner, payload = {} }) {
    if (typeof taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(taskId)) throw new TypeError('taskId must be a UUID');
    if (typeof goal !== 'string' || !goal.trim()) throw new TypeError('goal is required');
    if (typeof owner !== 'string' || !owner.trim()) throw new TypeError('owner is required');
    await this._registry('submit', [
      '--title=' + goal.trim().slice(0, 240),
      '--owner', owner,
      '--key', taskId,
      '--payload', JSON.stringify({ taskId, ...payload })
    ]);
    const lease = await this._registry('claim', [
      '--owner', owner, '--lease', String(this.leaseSeconds), '--idempotency-key', taskId
    ]);
    if (!lease) return null;
    return { lease, owner, taskId, registryTaskId: lease.task_id };
  }

  startHeartbeat(taskId, owner) {
    let lastError = null;
    let pending = Promise.resolve();
    const intervalMs = Math.max(5000, Math.floor(this.leaseSeconds * 1000 / 3));
    const timer = setInterval(() => {
      pending = pending.then(() => this._registry('heartbeat', [
        taskId, '--owner', owner, '--lease', String(this.leaseSeconds)
      ])).catch(error => {
        lastError = error;
        clearInterval(timer);
      });
    }, intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return {
      stop: async () => {
        clearInterval(timer);
        await pending;
        return lastError;
      }
    };
  }

  async completeTask(taskId, owner, result = {}) {
    return this._registry('complete', [taskId, '--owner', owner, '--result', JSON.stringify(result)]);
  }

  async failTask(taskId, owner, error) {
    return this._registry('fail', [taskId, '--owner', owner, '--error', String(error || 'orchestrator_failed').slice(0, 2000)]);
  }

  async quantumHealth() {
    const result = await runProcess(this.python, ['-m', 'quantum', 'health'], {
      cwd: this.root, timeoutMs: 15000, maxOutputBytes: 1024 * 1024
    });
    return parseJsonOutput(result.stdout, 'quantum_health');
  }

  async runQuantumExperiment(options = {}) {
    const kind = options.kind || 'bell';
    const shots = options.shots ?? 1024;
    const seed = options.seed ?? 369;
    const qubits = options.qubits ?? 3;
    if (!['bell', 'ghz'].includes(kind)) throw new TypeError('kind must be bell or ghz');
    if (!Number.isInteger(shots) || shots < 1 || shots > 4096) throw new RangeError('shots must be 1..4096');
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('seed must be uint32');
    if (!Number.isInteger(qubits) || qubits < 2 || qubits > 12) throw new RangeError('qubits must be 2..12');
    fs.mkdirSync(this.quantumOutput, { recursive: true });
    const result = await runProcess(this.python, [
      '-m', 'quantum', kind, '--shots', String(shots), '--seed', String(seed),
      '--qubits', String(qubits), '--output', path.relative(this.root, this.quantumOutput)
    ], { cwd: this.root, timeoutMs: 60000, maxOutputBytes: 4 * 1024 * 1024 });
    return parseJsonOutput(result.stdout, 'quantum_' + kind);
  }
}

function createQuantumOrchestratorBridge(options) {
  return new QuantumOrchestratorBridge(options);
}

module.exports = { QuantumOrchestratorBridge, createQuantumOrchestratorBridge, runProcess };
