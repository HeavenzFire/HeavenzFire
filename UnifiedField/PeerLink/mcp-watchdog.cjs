'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ENTRY = path.join(__dirname, 'heavenzfire-mcp.cjs');
const PORT = 18888;
const HOST = '127.0.0.1';

function healthMatches(health, fingerprint) {
  return Boolean(health && health.ok === true && health.service === 'heavenzfire-mcp' &&
    health.port === PORT && health.host === HOST && health.listener === true &&
    health.credential?.configured === true && health.credential.fingerprint === fingerprint &&
    typeof health.version === 'string' && typeof health.protocol === 'string' &&
    Number.isFinite(health.uptimeSeconds) && health.watchdog?.status === 'supervised');
}

async function probeHealth(fingerprint, timeoutMs = 1500) {
  try {
    const response = await fetch(`http://${HOST}:${PORT}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok && healthMatches(await response.json(), fingerprint);
  } catch {
    return false;
  }
}

function isPortListening(port = PORT, host = HOST, timeoutMs = 500) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    const finish = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function stopOwnedChild(child, timeoutMs = 5000) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer;
    const finish = error => {
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      if (error) reject(error);
      else resolve();
    };
    const onExit = () => finish();
    child.once('exit', onExit);
    timer = setTimeout(() => {
      if (child.exitCode !== null) return finish();
      child.kill();
      timer = setTimeout(() => finish(new Error('owned_mcp_process_did_not_stop')), timeoutMs);
    }, timeoutMs);
    if (!child.kill()) {
      if (child.exitCode !== null) finish();
      else finish(new Error('owned_mcp_process_stop_failed'));
    }
  });
}

async function acquireLock(lockPath) {
  await fsp.mkdir(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = await fsp.open(lockPath, 'wx', 0o600);
      await fd.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      await fd.close();
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let lock;
      let readFailure = null;
      for (let readAttempt = 0; readAttempt < 10; readAttempt++) {
        try {
          lock = JSON.parse(await fsp.readFile(lockPath, 'utf8'));
          readFailure = null;
          break;
        } catch (readError) {
          readFailure = readError;
          if (readError.code === 'ENOENT') break;
          if (readAttempt < 9) await new Promise(resolve => setTimeout(resolve, 10));
        }
      }
      if (!lock) {
        if (readFailure?.code === 'ENOENT') continue;
        throw new Error('watchdog_lock_corrupt');
      }
      if (processAlive(lock.pid)) return false;
      await fsp.unlink(lockPath).catch(unlinkError => {
        if (unlinkError.code !== 'ENOENT') throw unlinkError;
      });
    }
  }
  return false;
}

async function releaseLock(lockPath) {
  try {
    const lock = JSON.parse(await fsp.readFile(lockPath, 'utf8'));
    if (lock.pid === process.pid) await fsp.unlink(lockPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

class WatchdogController {
  constructor({
    probe = async () => false,
    listener = async () => false,
    start = async () => { throw new Error('watchdog_start_adapter_missing'); },
    stop = stopOwnedChild,
    audit = () => {},
    sleep = async () => {},
    now = Date.now,
    random = Math.random,
    config = {}
  } = {}) {
    this.probe = probe;
    this.listener = listener;
    this.start = start;
    this.stop = stop;
    this.audit = audit;
    this.sleep = sleep;
    this.now = now;
    this.random = random;
    this.config = {
      baseDelayMs: 1000,
      maxDelayMs: 60000,
      jitter: 0.2,
      maxAttempts: 5,
      windowMs: 10 * 60 * 1000,
      ...config
    };
    this.child = null;
    this.restartTimes = [];
    this.stopped = false;
    this.lastFingerprint = null;
  }

  async checkOnce(fingerprint) {
    if (this.stopped) return { status: 'escalated', reason: 'restart_limit' };
    this.lastFingerprint = fingerprint;
    if (await this.probe(fingerprint)) {
      if (!this.child) {
        this.stopped = true;
        this.audit({ event: 'escalation', reason: 'unowned_mcp_process' });
        return { status: 'escalated', reason: 'unowned_mcp_process' };
      }
      this.audit({ event: 'health_ok', port: PORT });
      return { status: 'healthy' };
    }
    this.audit({ event: 'health_failure', port: PORT });
    if (this.child) {
      const owned = this.child;
      await this.stop(owned);
      this.child = null;
      this.audit({ event: 'stop', pid: Number.isInteger(owned.pid) ? owned.pid : null, owner: 'watchdog' });
    }
    if (await this.listener()) {
      this.stopped = true;
      this.audit({ event: 'escalation', reason: 'unverified_listener_on_18888' });
      return { status: 'escalated', reason: 'unverified_listener_on_18888' };
    }
    const cutoff = this.now() - this.config.windowMs;
    this.restartTimes = this.restartTimes.filter(timestamp => timestamp > cutoff);
    if (this.restartTimes.length >= this.config.maxAttempts) {
      this.stopped = true;
      this.audit({ event: 'escalation', reason: 'restart_limit', attempts: this.restartTimes.length });
      return { status: 'escalated', reason: 'restart_limit' };
    }
    const attempt = this.restartTimes.length;
    const base = Math.min(this.config.baseDelayMs * (2 ** attempt), this.config.maxDelayMs);
    const delayMs = Math.min(this.config.maxDelayMs,
      Math.round(base * (1 + ((this.random() * 2 - 1) * this.config.jitter))));
    this.audit({ event: 'backoff', attempt: attempt + 1, delayMs });
    await this.sleep(delayMs);
    if (await this.listener()) {
      this.stopped = true;
      this.audit({ event: 'escalation', reason: 'unverified_listener_on_18888' });
      return { status: 'escalated', reason: 'unverified_listener_on_18888' };
    }
    this.restartTimes.push(this.now());
    try {
      this.child = await this.start(fingerprint);
    } catch (error) {
      this.audit({ event: 'restart_failed', reason: error.code || 'spawn_failed' });
      return { status: 'restart_failed' };
    }
    this.audit({ event: 'restart', attempt: attempt + 1, port: PORT });
    if (await this.probe(fingerprint)) {
      this.audit({ event: 'recovery', port: PORT });
      return { status: 'recovered' };
    }
    return { status: 'restarted_unhealthy' };
  }

  async shutdown() {
    if (this.child) {
      const owned = this.child;
      await this.stop(owned);
      this.child = null;
      this.audit({ event: 'stop', pid: Number.isInteger(owned.pid) ? owned.pid : null, owner: 'watchdog_shutdown' });
    }
    this.audit({ event: 'stop', owner: 'watchdog' });
  }
}

function readVerifier(verifierPath) {
  const candidates = [path.join(path.dirname(verifierPath), 'mcp-token.verifier'), verifierPath];
  const values = candidates.filter(file => fs.existsSync(file)).map(file => fs.readFileSync(file, 'utf8').trim().toLowerCase());
  if (values.length === 0) throw new Error('owner_credential_verifier_missing');
  if (values.some(value => !/^[a-f0-9]+$/.test(value) || value.length !== 64)) throw new Error('owner_credential_hash_invalid');
  if (values.some(value => value !== values[0])) throw new Error('owner_credential_verifiers_conflict');
  return values[0];
}

function createAuditWriter(auditPath, output = () => {}) {
  return record => {
    const event = { timestamp: new Date().toISOString(), ...record };
    fs.appendFileSync(auditPath, JSON.stringify(event) + '\n', { mode: 0o600 });
    output(JSON.stringify(event));
  };
}

function createWindowsController() {
  const local = process.env.LOCALAPPDATA;
  if (!local) throw new Error('LOCALAPPDATA_required');
  const state = path.join(local, 'HeavenzFire', 'state');
  const logs = path.join(local, 'HeavenzFire', 'logs');
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(logs, { recursive: true });
  const verifierPath = path.join(state, 'mcp-token.sha256');
  const auditPath = path.join(logs, 'mcp-watchdog.jsonl');
  const writeAudit = createAuditWriter(auditPath, line => process.stdout.write(line + '\n'));
  let expectedVerifier = '';
  const controller = new WatchdogController({
    probe: async fingerprint => probeHealth(fingerprint),
    listener: () => isPortListening(),
    audit: writeAudit,
    sleep: delay => new Promise(resolve => setTimeout(resolve, delay)),
    start: fingerprint => {
      const root = path.resolve(__dirname, '..', '..');
      const env = {
        ...process.env,
        HF_MCP_HOST: HOST,
        HF_MCP_PORT: String(PORT),
        HF_MCP_ROOT: root,
        HF_MCP_TOKEN_HASH: expectedVerifier,
        HF_MCP_OWNER_TOKEN_HASH: expectedVerifier,
        HF_MCP_WATCHDOG_STATUS: 'supervised'
      };
      delete env.HF_MCP_TOKEN;
      return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [ENTRY], {
          cwd: root,
          env,
          stdio: ['ignore', 'ignore', 'ignore'],
          windowsHide: true
        });
        child.once('error', reject);
        child.once('spawn', () => {
          child.removeListener('error', reject);
          resolve(child);
        });
      });
    }
  });
  return {
    controller,
    state,
    fingerprint() {
      expectedVerifier = readVerifier(verifierPath);
      return expectedVerifier.slice(0, 16);
    }
  };
}

async function run() {
  const local = process.env.LOCALAPPDATA;
  if (!local) throw new Error('LOCALAPPDATA_required');
  const state = path.join(local, 'HeavenzFire', 'state');
  const lockPath = path.join(state, 'mcp-watchdog.lock');
  if (!await acquireLock(lockPath)) {
    process.stdout.write('HeavenzFire MCP watchdog already running; no duplicate was started.\n');
    return;
  }
  const runtime = createWindowsController();
  const { controller } = runtime;
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    try { await controller.shutdown(); }
    catch (error) {
      process.stderr.write(JSON.stringify({ event: 'watchdog_stop_error', reason: error.code || 'owned_process_stop_failed' }) + '\n');
      process.exitCode = 1;
    } finally {
      try { await releaseLock(lockPath); }
      catch {
        process.stderr.write('HeavenzFire MCP watchdog lock cleanup failed; inspect the lock PID before removing it.\n');
        process.exitCode = 1;
      }
    }
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  controller.audit({ event: 'start', port: PORT });
  try {
    while (!stopping && !controller.stopped) {
      const fingerprint = await runtime.fingerprint();
      await controller.checkOnce(fingerprint);
      if (!controller.stopped && !stopping) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    if (controller.stopped) controller.audit({ event: 'watchdog_stopped', reason: 'escalation' });
  } finally {
    await stop();
  }
}

if (require.main === module) {
  run().catch(error => {
    process.stderr.write(JSON.stringify({ event: 'watchdog_error', reason: error.message }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = {
  WatchdogController,
  acquireLock,
  createAuditWriter,
  healthMatches,
  isPortListening,
  probeHealth,
  processAlive,
  releaseLock
};
