'use strict';
// HeavenzFire Commander: loopback-only, allowlisted local worker supervisor.
// It never runs arbitrary shell text and never merges branches.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { createWorkerLeaseRegistry } = require('../UnifiedField/LocalOrchestrator/worker-lease-registry.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HF_COMMANDER_PORT || 8765);
const ROOT = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local'), 'HeavenzFire', 'Commander');
const PUBLIC = path.join(__dirname, 'public');
const WORKER_CONFIG = path.join(__dirname, 'workers.json');
const EVENT_LOG = path.join(DATA, 'commander-events.jsonl');
const APPROVALS = path.join(DATA, 'approvals.json');
fs.mkdirSync(DATA, { recursive: true });
const token = crypto.randomBytes(32).toString('hex');
const registry = createWorkerLeaseRegistry({ eventLogPath: path.join(DATA, 'worker-leases.jsonl') });
const children = new Map();

function appendEvent(type, detail) {
  const prev = fs.existsSync(EVENT_LOG) ? fs.readFileSync(EVENT_LOG, 'utf8').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] : null;
  let prevHash = '0'.repeat(64);
  if (prev) { try { prevHash = JSON.parse(prev).hash; } catch { throw new Error('commander_ledger_corrupt'); } }
  const event = { at: new Date().toISOString(), type, detail, previousHash: prevHash };
  event.hash = crypto.createHash('sha256').update(JSON.stringify(event)).digest('hex');
  fs.appendFileSync(EVENT_LOG, JSON.stringify(event) + os.EOL, { encoding: 'utf8', mode: 0o600 });
  return event;
}
function readApprovals() {
  try { const v = JSON.parse(fs.readFileSync(APPROVALS, 'utf8')); return Array.isArray(v) ? v : []; }
  catch (e) { if (e.code === 'ENOENT') return []; throw new Error('approval_store_corrupt'); }
}
function writeApprovals(items) {
  const tmp = APPROVALS + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, APPROVALS);
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a || '')), bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
  res.end(JSON.stringify(value));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (Buffer.byteLength(raw) > 16384) { reject(new Error('body_too_large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('invalid_json')); } });
    req.on('error', reject);
  });
}
function loadWorkers() {
  try {
    const parsed = JSON.parse(fs.readFileSync(WORKER_CONFIG, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('workers_config_must_be_array');
    return parsed;
  } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function workerPublic() {
  return [...children.entries()].map(([id, child]) => ({ id, pid: child.pid || null, running: child.exitCode === null && !child.killed }));
}
function verifyLedger() {
  if (!fs.existsSync(EVENT_LOG)) return { ok: true, events: 0 };
  const lines = fs.readFileSync(EVENT_LOG, 'utf8').split(/\r?\n/).filter(Boolean);
  let previousHash = '0'.repeat(64);
  for (const line of lines) {
    const item = JSON.parse(line), claimed = item.hash;
    const copy = { ...item }; delete copy.hash;
    const actual = crypto.createHash('sha256').update(JSON.stringify(copy)).digest('hex');
    if (item.previousHash !== previousHash || claimed !== actual) return { ok: false, events: lines.length };
    previousHash = claimed;
  }
  return { ok: true, events: lines.length, lastHash: previousHash };
}
async function handle(req, res) {
  const host = String(req.headers.host || '');
  if (host !== HOST + ':' + PORT && host !== 'localhost:' + PORT) return send(res, 403, { ok: false, error: 'invalid_host' });
  const origin = req.headers.origin;
  if (origin && origin !== 'http://' + HOST + ':' + PORT && origin !== 'http://localhost:' + PORT) return send(res, 403, { ok: false, error: 'cross_origin_denied' });
  const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'HeavenzFire Commander', host: HOST, port: PORT, workerProcesses: children.size });
  if (req.method === 'GET' && url.pathname === '/') {
    const html = fs.readFileSync(path.join(PUBLIC, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    return res.end(html);
  }
  if (req.method === 'GET' && url.pathname === '/api/session') return send(res, 200, { token, repo: 'HeavenzFire/HeavenzFire', branchPolicy: 'branch-only; no merge endpoint' });
  if (!safeEqual(req.headers.authorization, 'Bearer ' + token)) return send(res, 401, { ok: false, error: 'pairing_token_required' });
  if (req.method === 'GET' && url.pathname === '/api/snapshot') {
    return send(res, 200, { ok: true, repository: 'HeavenzFire/HeavenzFire', workers: registry.snapshot(), localProcesses: workerPublic(), approvals: readApprovals().filter(x => x.status === 'pending'), ledger: verifyLedger() });
  }
  if (req.method === 'GET' && url.pathname === '/api/ledger') {
    const lines = fs.existsSync(EVENT_LOG) ? fs.readFileSync(EVENT_LOG, 'utf8').split(/\r?\n/).filter(Boolean).slice(-200).map(JSON.parse) : [];
    return send(res, 200, { ok: true, verification: verifyLedger(), events: lines });
  }
  if (req.method === 'POST' && url.pathname === '/api/approvals') {
    const body = await readBody(req);
    if (typeof body.summary !== 'string' || body.summary.trim().length < 3 || body.summary.length > 1000) return send(res, 400, { ok: false, error: 'summary_invalid' });
    const items = readApprovals();
    const item = { id: crypto.randomUUID(), summary: body.summary.trim(), branch: String(body.branch || '').slice(0, 120), evidence: Array.isArray(body.evidence) ? body.evidence.slice(0, 20) : [], status: 'pending', createdAt: new Date().toISOString(), decidedAt: null, decidedBy: null };
    items.push(item); writeApprovals(items); appendEvent('approval_requested', { id: item.id, summary: item.summary, branch: item.branch });
    return send(res, 201, { ok: true, approval: item });
  }
  const decision = url.pathname.match(/^\/api\/approvals\/([0-9a-f-]{36})\/decision$/);
  if (req.method === 'POST' && decision) {
    const body = await readBody(req);
    if (!['approved', 'rejected'].includes(body.decision) || body.actor !== 'Zach') return send(res, 400, { ok: false, error: 'decision_must_be_explicit_Zach_approval_or_rejection' });
    const items = readApprovals(), item = items.find(x => x.id === decision[1]);
    if (!item || item.status !== 'pending') return send(res, 404, { ok: false, error: 'pending_approval_not_found' });
    item.status = body.decision; item.decidedAt = new Date().toISOString(); item.decidedBy = 'Zach';
    writeApprovals(items); appendEvent('approval_' + body.decision, { id: item.id, actor: 'Zach' });
    return send(res, 200, { ok: true, approval: item, note: 'Approval records a human decision only; it does not merge or deploy.' });
  }
  if (req.method === 'POST' && url.pathname === '/api/workers/spawn') {
    const body = await readBody(req), spec = loadWorkers().find(x => x.id === body.workerId);
    if (!spec || typeof spec.script !== 'string' || children.has(spec.id)) return send(res, 409, { ok: false, error: 'worker_not_allowlisted_or_already_running' });
    const script = path.resolve(ROOT, spec.script);
    if (!script.startsWith(ROOT + path.sep) || !fs.existsSync(script) || !script.endsWith('.cjs')) return send(res, 400, { ok: false, error: 'worker_script_must_be_existing_repo_local_cjs' });
    const child = spawn(process.execPath, [script], { cwd: ROOT, shell: false, windowsHide: true, stdio: 'ignore', env: { PATH: process.env.PATH || '', SystemRoot: process.env.SystemRoot || '', LOCALAPPDATA: process.env.LOCALAPPDATA || '', USERPROFILE: process.env.USERPROFILE || '', HF_COMMANDER_WORKER_ID: spec.id } });
    children.set(spec.id, child);
    child.on('exit', (code, signal) => { children.delete(spec.id); try { appendEvent('worker_exit', { id: spec.id, code, signal }); } catch {} });
    appendEvent('worker_spawned', { id: spec.id, pid: child.pid, script: spec.script });
    return send(res, 202, { ok: true, worker: { id: spec.id, pid: child.pid }, note: 'Only the preconfigured local script was spawned; this does not create a GPT instance.' });
  }
  return send(res, 404, { ok: false, error: 'not_found' });
}
const server = http.createServer((req, res) => { handle(req, res).catch(error => send(res, 500, { ok: false, error: String(error.message || error).slice(0, 200) })); });
server.on('error', error => { if (error.code === 'EADDRINUSE') { process.stderr.write('Commander did not start: 127.0.0.1:' + PORT + ' is already occupied. Existing service left untouched. Set HF_COMMANDER_PORT to a free loopback port.\n'); process.exitCode = 1; } else throw error; });
server.listen(PORT, HOST, () => process.stdout.write('HeavenzFire Commander listening at http://' + HOST + ':' + PORT + '/\nPairing token (keep private): ' + token + '\n'));
process.on('SIGINT', () => { for (const child of children.values()) child.kill(); server.close(); });
process.on('SIGTERM', () => { for (const child of children.values()) child.kill(); server.close(); });
