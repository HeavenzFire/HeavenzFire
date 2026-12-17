'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function validateService(input, repoRoot) {
  if (!input || typeof input.id !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(input.id)) throw Error('invalid_service_id');
  if (typeof input.script !== 'string' || !input.script.trim()) throw Error('invalid_service_script');
  const realRoot = fs.realpathSync(repoRoot);
  const candidate = path.resolve(realRoot, input.script);
  const lexicalRel = path.relative(realRoot, candidate);
  if (!lexicalRel || lexicalRel.startsWith('..' + path.sep) || lexicalRel === '..' || path.isAbsolute(lexicalRel)) throw Error('service_script_outside_repo');
  let script;
  try { script = fs.realpathSync(candidate); }
  catch { throw Error('service_script_not_found'); }
  const rel = path.relative(realRoot, script);
  if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) throw Error('service_script_outside_repo');
  if (!fs.statSync(script).isFile()) throw Error('service_script_not_file');
  if (!Array.isArray(input.args || []) || (input.args || []).some(x => typeof x !== 'string' || x.length > 2048)) throw Error('invalid_service_args');
  const u = new URL(input.healthUrl);
  if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname.toLowerCase()) || u.username || u.password || u.search || u.hash) throw Error('health_target_must_be_loopback_http');
  const env = input.env || {};
  if (!env || typeof env !== 'object' || Array.isArray(env) || Object.entries(env).some(([k,v]) => !/^[A-Z_][A-Z0-9_]*$/.test(k) || typeof v !== 'string')) throw Error('invalid_service_env');
  const healthMode = input.healthMode || 'strict';
  if (!['strict','liveness'].includes(healthMode)) throw Error('invalid_health_mode');
  const existingPid = input.existingPid == null ? null : Number(input.existingPid);
  if (existingPid !== null && (!Number.isSafeInteger(existingPid) || existingPid < 1)) throw Error('invalid_existing_pid');
  return {
    id: input.id, script, args: [...(input.args || [])], healthUrl: u.toString(), env, existingPid, healthMode,
    startupGraceMs: Math.max(1000, Math.min(Number(input.startupGraceMs || 15000), 120000))
  };
}

function createProcessGuardian(options = {}) {
  const repoRoot = path.resolve(options.repoRoot || process.cwd());
  const logDir = path.resolve(options.logDir || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'HeavenzFire', 'Canopy', 'logs'));
  const host = options.host || '127.0.0.1';
  if (!LOOPBACK.has(host)) throw Error('guardian_api_must_bind_loopback');
  const port = Number(options.port ?? 18994);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('invalid_guardian_port');
  const intervalMs = Math.max(1000, Math.min(Number(options.intervalMs || 2000), 30000));
  const timeoutMs = Math.max(250, Math.min(Number(options.timeoutMs || 1200), 10000));
  const failureThreshold = Math.max(2, Math.min(Number(options.failureThreshold || 3), 10));
  const maxRestarts = Math.max(3, Math.min(Number(options.maxRestarts || 10), 50));
  const restartWindowMs = Math.max(10000, Number(options.restartWindowMs || 300000));
  const baseBackoffMs = Math.max(250, Number(options.baseBackoffMs || 1000));
  const maxBackoffMs = Math.max(baseBackoffMs, Number(options.maxBackoffMs || 30000));
  const services = (options.services || []).map(s => validateService(s, repoRoot));
  if (!services.length || new Set(services.map(s => s.id)).size !== services.length) throw Error('services_required_and_unique');

  const records = new Map(services.map(s => [s.id, {
    spec: s, child: null, adopted: false, state: 'WAITING', pid: null, startedAt: null,
    lastHealthyAt: null, lastError: null, consecutiveFailures: 0,
    restartCount: 0, consecutiveRestarts: 0, restartTimes: [], nextStartAt: 0, lastExitCode: null
  }]));
  let server = null, timer = null, stopping = false, ticking = false;

  function publicRecord(r) {
    return {
      id: r.spec.id, state: r.state, pid: r.pid, adopted: r.adopted, startedAt: r.startedAt,
      lastHealthyAt: r.lastHealthyAt, lastError: r.lastError,
      consecutiveFailures: r.consecutiveFailures, restartCount: r.restartCount,
      nextStartAt: r.nextStartAt || null, lastExitCode: r.lastExitCode
    };
  }
  function snapshot() {
    const list = [...records.values()].map(publicRecord);
    return {
      ok: true, healthy: list.every(x => x.state === 'UP'),
      checkedAt: new Date().toISOString(),
      counts: { total: list.length, up: list.filter(x => x.state === 'UP').length, restarting: list.filter(x => ['BACKOFF','STARTING','CIRCUIT_OPEN'].includes(x.state)).length, down: list.filter(x => x.state === 'DOWN').length },
      services: list
    };
  }
  function scheduleRestart(r, reason) {
    if (stopping) return;
    const now = Date.now();
    r.restartTimes = r.restartTimes.filter(t => now - t < restartWindowMs);
    r.restartTimes.push(now);
    r.restartCount++;
    r.consecutiveRestarts++;
    r.lastError = reason || 'child_exited';
    if (r.restartTimes.length > maxRestarts) {
      r.state = 'CIRCUIT_OPEN';
      r.nextStartAt = now + Math.min(60000, restartWindowMs);
      r.restartTimes = [];
      return;
    }
    const exponent = Math.min(r.consecutiveRestarts - 1, 10);
    const delay = Math.min(maxBackoffMs, baseBackoffMs * (2 ** exponent));
    r.state = 'BACKOFF';
    r.nextStartAt = now + delay;
  }
  function pidAlive(pid) {
    if (!Number.isSafeInteger(pid) || pid < 1) return false;
    try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
  }
  function adoptExisting(r) {
    const pid = r.spec.existingPid;
    if (!pid || !pidAlive(pid)) return false;
    r.pid = pid; r.adopted = true; r.startedAt = new Date().toISOString(); r.state = 'STARTING';
    r.spec.existingPid = null;
    return true;
  }
  function launch(r) {
    if (stopping || r.pid || r.child || Date.now() < r.nextStartAt) return;
    r.state = 'STARTING';
    const outPath = path.join(logDir, r.spec.id + '.guardian.out.log');
    const errPath = path.join(logDir, r.spec.id + '.guardian.err.log');
    fs.mkdirSync(logDir, { recursive: true });
    const outFd = fs.openSync(outPath, 'a', 0o600);
    const errFd = fs.openSync(errPath, 'a', 0o600);
    let child;
    try {
      const childEnv = { ...process.env };
      for (const key of Object.keys(childEnv)) { if (/(?:TOKEN|KEY|SECRET|PASSWORD)$/i.test(key) || key === 'HF_CANOPY_GUARDIAN_SPECS') delete childEnv[key]; }
      Object.assign(childEnv, r.spec.env);
      child = spawn(process.execPath, [r.spec.script, ...r.spec.args], {
        cwd: repoRoot, env: childEnv,
        windowsHide: true, shell: false, stdio: ['ignore', outFd, errFd]
      });
    } catch (e) {
      fs.closeSync(outFd); fs.closeSync(errFd);
      scheduleRestart(r, e.code || 'spawn_failed');
      return;
    }
    fs.closeSync(outFd); fs.closeSync(errFd);
    r.child = child; r.pid = child.pid || null; r.startedAt = new Date().toISOString();
    r.state = 'STARTING'; r.consecutiveFailures = 0;
    child.once('error', e => {
      if (r.child !== child) return;
      r.child = null; r.pid = null; scheduleRestart(r, e.code || 'child_error');
    });
    child.once('exit', (code, signal) => {
      if (r.child !== child) return;
      r.child = null; r.pid = null; r.lastExitCode = code;
      if (!stopping) scheduleRestart(r, signal ? 'child_signal_' + signal : 'child_exit_' + code);
      else r.state = 'STOPPED';
    });
  }
  async function probe(r) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(r.spec.healthUrl, { method: 'GET', redirect: 'error', signal: controller.signal, headers: { accept: 'application/json' } });
      if (!response.ok) return { ok: false, error: 'http_' + response.status };
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const body = await response.json();
        if (body && (body.ok === false || body.manifestValid === false || body.ledgerValid === false || (r.spec.healthMode === 'strict' && body.healthy === false))) return { ok: false, error: 'health_reported_unhealthy' };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.name === 'AbortError' ? 'health_timeout' : (e.cause?.code || e.code || 'health_probe_failed') };
    } finally { clearTimeout(timerId); }
  }
  async function terminate(r, reason) {
    const child = r.child, pid = r.pid;
    if (!child && !(r.adopted && pid)) return;
    r.state = 'STOPPING'; r.lastError = reason;
    if (child) {
      try { child.kill(); } catch {}
      await new Promise(resolve => {
        const fallback = setTimeout(() => {
          if (r.child === child) { try { child.kill('SIGKILL'); } catch {} }
          resolve();
        }, 3000);
        child.once('exit', () => { clearTimeout(fallback); resolve(); });
      });
      return;
    }
    try { process.kill(pid); } catch {}
    const deadline = Date.now() + 3000;
    while (pidAlive(pid) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
    if (pidAlive(pid)) { r.state = 'DOWN'; r.lastError = 'adopted_process_would_not_stop'; return; }
    r.pid = null; r.adopted = false; r.startedAt = null;
    scheduleRestart(r, reason || 'adopted_process_unhealthy');
  }
  async function tick() {
    if (stopping || ticking) return snapshot();
    ticking = true;
    try {
      for (const r of records.values()) {
        if (r.adopted && !pidAlive(r.pid)) {
          r.pid = null; r.adopted = false; r.startedAt = null;
          scheduleRestart(r, 'adopted_process_exit');
        }
        if (!r.pid) { if (Date.now() >= r.nextStartAt) launch(r); continue; }
        const age = Date.now() - Date.parse(r.startedAt);
        if (age < r.spec.startupGraceMs) continue;
        const result = await probe(r);
        if (result.ok) {
          r.state = 'UP'; r.lastHealthyAt = new Date().toISOString();
          r.lastError = null; r.consecutiveFailures = 0; r.consecutiveRestarts = 0; r.restartTimes = [];
        } else {
          r.lastError = result.error; r.consecutiveFailures++;
          r.state = 'DEGRADED';
          if (r.consecutiveFailures >= failureThreshold) await terminate(r, 'health_failure_' + result.error);
        }
      }
      return snapshot();
    } finally { ticking = false; }
  }
  function send(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(data);
  }
  async function start() {
    if (server) return server.address();
    stopping = false;
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'read_only' });
      if (u.pathname === '/health') { const s = snapshot(); return send(res, 200, { ok: true, service: 'canopy-process-guardian', healthy: s.healthy, counts: s.counts }); }
      if (u.pathname === '/snapshot') return send(res, 200, snapshot());
      return send(res, 404, { ok: false, error: 'not_found' });
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    for (const r of records.values()) adoptExisting(r);
    await tick();
    timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
    timer.unref?.();
    return server.address();
  }
  async function stop() {
    stopping = true;
    if (timer) clearInterval(timer);
    timer = null;
    await Promise.all([...records.values()].map(async r => {
      if (!r.child) { r.state = 'STOPPED'; return; }
      const child = r.child;
      try { child.kill(); } catch {}
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 2500);
        child.once('exit', () => { clearTimeout(timeout); resolve(); });
      });
      if (r.child === child) { try { child.kill('SIGKILL'); } catch {} }
      r.child = null; r.pid = null; r.state = 'STOPPED';
    }));
    if (server) { const s = server; server = null; await new Promise(resolve => s.close(() => resolve())); }
  }
  return Object.freeze({ start, stop, tick, getSnapshot: snapshot });
}

function defaultServiceSpecs() {
  const stateRoot = process.env.HF_CANOPY_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'HeavenzFire', 'Canopy');
  const rootkeeperState = process.env.HF_ROOTKEEPER_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'HeavenzFire', 'Rootkeeper');
  const onlyStrings = values => Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === 'string'));
  return [
    {
      id: 'peerlink', script: 'services/canopy-supervisor/peerlink-launch.cjs',
      healthUrl: 'http://127.0.0.1:18990/health', startupGraceMs: 15000,
      env: onlyStrings({
        HF_PEERLINK_TOKEN: process.env.HF_PEERLINK_TOKEN,
        HF_PEERLINK_HOST: '127.0.0.1', HF_PEERLINK_PORT: '18990',
        HF_PEERLINK_JOURNAL: path.join(stateRoot, 'peerlink-events.jsonl')
      })
    },
    {
      id: 'peerlink-agent', script: 'UnifiedField/PeerLink/peerlink-agent-service.cjs',
      healthUrl: 'http://127.0.0.1:18995/health', healthMode: 'liveness', startupGraceMs: 15000,
      env: onlyStrings({
        HF_PEERLINK_TOKEN: process.env.HF_PEERLINK_TOKEN,
        HF_PEERLINK_HUB_URL: 'http://127.0.0.1:18990/',
        HF_PEERLINK_PEER_ID: 'heavenzfire-local-ollama',
        HF_PEERLINK_INFERENCE_URL: 'http://127.0.0.1:11434',
        HF_PEERLINK_MODEL: 'qwen2.5:0.5b',
        HF_PEERLINK_TIMEOUT_MS: '120000',
        HF_PEERLINK_AGENT_HOST: '127.0.0.1', HF_PEERLINK_AGENT_PORT: '18995'
      })
    },
    {
      id: 'orchestrator', script: 'UnifiedField/LocalOrchestrator/orchestrator.cjs',
      healthUrl: 'http://127.0.0.1:18797/health', startupGraceMs: 20000,
      env: onlyStrings({
        HF_ORCHESTRATOR_BEARER_TOKEN: process.env.HF_ORCHESTRATOR_BEARER_TOKEN,
        HF_APPROVAL_HMAC_KEY: process.env.HF_APPROVAL_HMAC_KEY,
        HF_ORCHESTRATOR_HOST: '127.0.0.1', HF_ORCHESTRATOR_PORT: '18797',
        HF_ORCHESTRATOR_PROVIDER: 'peerlink', HF_LOCAL_MODEL: 'qwen2.5:0.5b',
        HF_OLLAMA_URL: 'http://127.0.0.1:11434', HF_PEERLINK_URL: 'http://127.0.0.1:18990',
        HF_PEERLINK_TOKEN: process.env.HF_PEERLINK_TOKEN, HF_PEERLINK_TIMEOUT_MS: '120000',
        HF_TASK_LEDGER_PATH: path.join(stateRoot, 'tasks.jsonl'),
        HF_WORKER_LEASE_LOG_PATH: path.join(stateRoot, 'worker-leases.jsonl')
      })
    },
    {
      id: 'rootkeeper', script: 'services/canopy-supervisor/rootkeeper.cjs', args: ['--serve'],
      healthUrl: 'http://127.0.0.1:18993/health', startupGraceMs: 15000,
      env: { HF_ROOTKEEPER_PORT: '18993', HF_ROOTKEEPER_INTERVAL_MS: '60000', HF_ROOTKEEPER_STATE_DIR: rootkeeperState }
    },
    {
      id: 'canopy', script: 'services/canopy-supervisor/supervisor.cjs', args: ['--serve'], healthMode: 'liveness',
      healthUrl: 'http://127.0.0.1:18992/health', startupGraceMs: 15000,
      env: { HF_CANOPY_STATE_DIR: stateRoot, HF_CANOPY_PORT: '18992', HF_CANOPY_INTERVAL_MS: '15000' }
    }
  ];
}

module.exports = { createProcessGuardian, validateService, defaultServiceSpecs };
if (require.main === module) {
  const root = path.resolve(process.env.HF_CANOPY_REPO_ROOT || path.join(__dirname, '..', '..'));
  const services = process.env.HF_CANOPY_GUARDIAN_SPECS ? JSON.parse(process.env.HF_CANOPY_GUARDIAN_SPECS) : defaultServiceSpecs();
  const guardian = createProcessGuardian({
    repoRoot: root, services,
    logDir: path.join(process.env.HF_CANOPY_STATE_DIR || path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'HeavenzFire', 'Canopy'), 'logs'),
    port: Number(process.env.HF_CANOPY_GUARDIAN_PORT || 18994),
    intervalMs: Number(process.env.HF_CANOPY_GUARDIAN_INTERVAL_MS || 2000)
  });
  if (process.argv.includes('--serve')) {
    guardian.start().then(address => process.stdout.write(JSON.stringify({ service: 'canopy-process-guardian', address }) + '\n'))
      .catch(e => { process.stderr.write(String(e.message || e) + '\n'); process.exitCode = 1; });
    const shutdown = () => guardian.stop().finally(() => process.exit(0));
    process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
  } else {
    guardian.start().then(() => process.stdout.write(JSON.stringify(guardian.getSnapshot(), null, 2) + '\n'))
      .finally(() => guardian.stop()).catch(e => { process.stderr.write(String(e.message || e) + '\n'); process.exitCode = 1; });
  }
}