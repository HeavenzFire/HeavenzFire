'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fork } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const ROOT = __dirname;
const WORKERS = Number(process.env.HF_WORKERS || 32);
const DOTS = Number(process.env.HF_DOTS || 10000);
const MODE = process.argv[2] || 'run';
const WAL = path.join(ROOT, 'chaos.wal');
const PROOF = path.join(ROOT, 'chaos-proof.json');
const canonical = v => Buffer.from(JSON.stringify(v, Object.keys(v).sort()));
const stable = v => JSON.stringify(v, (_, x) => x && !Array.isArray(x) && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a],[b]) => a.localeCompare(b))) : x);
const hash = b => crypto.createHash('sha256').update(b).digest('hex');

function recoverWal(file) {
  if (!fs.existsSync(file)) return { records: [], truncated_bytes: 0 };
  const b = fs.readFileSync(file); let end = b.lastIndexOf(0x0a) + 1;
  const tail = b.length - end;
  if (tail) fs.truncateSync(file, end);
  const records = [];
  for (const line of b.subarray(0, end).toString('utf8').split('\n')) {
    if (!line) continue;
    const row = JSON.parse(line);
    if (row.kind === 'commit') records.push(row);
  }
  return { records, truncated_bytes: tail };
}

function appendWal(file, row, opts = {}) {
  if (opts.enospc) { const e = new Error('simulated ENOSPC'); e.code = 'ENOSPC'; throw e; }
  const fd = fs.openSync(file, 'a');
  try { fs.writeSync(fd, stable(row) + '\n'); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
}

if (process.env.HF_WORKER === '1') {
  process.on('message', msg => {
    if (!msg || msg.type !== 'task') return;
    const started = process.hrtime.bigint();
    const digest = hash(Buffer.from(`${msg.job}:${msg.dot}`));
    const skew = Number(process.env.HF_CLOCK_SKEW_MS || 0);
    process.send({ type: 'result', dot: msg.dot, epoch: msg.epoch, worker: process.pid,
      worker_wall_ms: Date.now() + skew, elapsed_ns: Number(process.hrtime.bigint() - started), digest });
  });
  process.send({ type: 'ready', pid: process.pid });
} else {
  async function run() {
    const started = performance.now();
    fs.rmSync(WAL, { force: true }); fs.rmSync(PROOF, { force: true });
    const job = crypto.randomBytes(12).toString('hex');
    const records = new Map();
    const epochs = new Map();
    const leases = new Map();
    const pending = new Set(Array.from({length: DOTS}, (_, i) => i));
    const workers = new Map();
    const delayed = [];
    let workerKills = 0, duplicateIpc = 0, staleRejected = 0, skewSamples = 0;
    let injectedEnospc = false, failClosed = false, diskFull = false, killed = false;
    const audit = { worker_kills: 0, duplicate_ipc: 0, stale_lease_rejections: 0, torn_wal_truncated_bytes: 0,
      enospc_fail_closed: false, clock_skew_samples: 0 };

    function commit(result) {
      if (failClosed) return false;
      if (records.has(result.dot)) { duplicateIpc++; audit.duplicate_ipc++; return false; }
      const current = leases.get(result.dot);
      if (!current || current.epoch !== result.epoch) { staleRejected++; audit.stale_lease_rejections++; return false; }
      try {
        appendWal(WAL, { kind: 'commit', dot: result.dot, epoch: result.epoch, digest: result.digest, worker_pid: result.worker }, { enospc: diskFull });
      } catch (e) {
        if (e.code === 'ENOSPC') { failClosed = true; audit.enospc_fail_closed = true; leases.delete(result.dot); pending.add(result.dot); return false; }
        throw e;
      }
      records.set(result.dot, result.digest); pending.delete(result.dot); leases.delete(result.dot);
      return true;
    }

    function spawn(id) {
      const child = fork(__filename, [], { env: { ...process.env, HF_WORKER: '1', HF_CLOCK_SKEW_MS: String(id % 2 ? 86400000 : -86400000) }, stdio: ['ignore','ignore','ignore','ipc'] });
      const slot = { id, child, busy: new Set(), ready: false, dead: false };
      workers.set(id, slot);
      child.on('error', () => {});
      child.on('message', msg => {
        if (msg.type === 'ready') { slot.ready = true; dispatch(slot); return; }
        if (msg.type !== 'result') return;
        skewSamples++; audit.clock_skew_samples++;
        slot.busy.delete(msg.dot);
        if (!killed && !injectedEnospc && msg.dot % 997 === 13 && delayed.length === 0) { delayed.push(msg); return; }
        const accepted = commit(msg);
        if (accepted && msg.dot % 211 === 7) { commit(msg); }
        dispatch(slot);
      });
      child.on('exit', () => {
        slot.dead = true;
        for (const dot of slot.busy) {
          const lease = leases.get(dot);
          if (lease && lease.pid === child.pid) { leases.delete(dot); pending.add(dot); }
        }
        slot.busy.clear();
        if (!finished && !failClosed) setTimeout(() => { if (!slot.replaced) { slot.replaced = true; spawn(id + WORKERS); } }, 5);
      });
      return slot;
    }

    function dispatch(slot) {
      if (!slot.ready || slot.dead || failClosed) return;
      while (slot.busy.size < 4 && pending.size) {
        const dot = pending.values().next().value;
        pending.delete(dot);
        const epoch = (epochs.get(dot) || 0) + 1; epochs.set(dot, epoch);
        leases.set(dot, { epoch, pid: slot.child.pid }); slot.busy.add(dot);
        try { slot.child.send({ type: 'task', job, dot, epoch }); }
        catch (_) { slot.busy.delete(dot); leases.delete(dot); pending.add(dot); break; }
      }
    }

    let finished = false;
    for (let i = 0; i < WORKERS; i++) spawn(i);
    await new Promise(resolve => {
      const timer = setInterval(() => {
        if (!killed && records.size > 1200) {
          killed = true;
          const victims = [...workers.values()].filter(w => !w.dead && w.busy.size).slice(0, 4);
          for (const w of victims) { workerKills++; audit.worker_kills++; w.child.kill('SIGKILL'); }
        }
        if (delayed.length && records.size > 1800) {
          const old = delayed.shift();
          const lease = leases.get(old.dot);
          if (lease) { leases.delete(old.dot); pending.add(old.dot); }
          commit(old); // delayed IPC must be fenced by the epoch check
        }
        if (!injectedEnospc && records.size > 3000) {
          injectedEnospc = true;
          const target = [...leases.entries()][0];
          if (!target) throw new Error('ENOSPC injection requires an active lease');
          const [dot, lease] = target;
          const before = fs.statSync(WAL).size;
          diskFull = true;
          commit({ dot, epoch: lease.epoch, digest: hash(Buffer.from(`${job}:${dot}`)), worker: lease.pid });
          if (!failClosed || fs.statSync(WAL).size !== before) throw new Error('coordinator did not fail closed on ENOSPC');
          // Resume only after the fault is removed; the failed task is requeued under a new lease epoch.
          diskFull = false;
          failClosed = false;
          for (const w of workers.values()) if (!w.dead) dispatch(w);
        }
        for (const w of workers.values()) dispatch(w);
        if (records.size === DOTS) { clearInterval(timer); finished = true; resolve(); }
        if (performance.now() - started > 120000) { clearInterval(timer); finished = true; resolve(); }
      }, 2);
    });
    for (const w of workers.values()) if (!w.dead) w.child.kill('SIGTERM');

    // Explicit stale-lease replay after all commits.
    const sample = { dot: 0, epoch: 0, digest: hash(Buffer.from('stale')), worker: -1 };
    commit(sample);
    // Tear the WAL with a partial record, then recover only newline-terminated records.
    fs.appendFileSync(WAL, '{"kind":"commit","dot":999999');
    const recovered = recoverWal(WAL); audit.torn_wal_truncated_bytes = recovered.truncated_bytes;
    const counts = new Map(); for (const r of recovered.records) counts.set(r.dot, (counts.get(r.dot) || 0) + 1);
    const duplicates = [...counts.values()].filter(n => n > 1).length;
    const complete = recovered.records.length === DOTS && counts.size === DOTS && [...Array(DOTS).keys()].every(i => counts.has(i);
    if (!complete || duplicates) throw new Error(`exactly-once coverage failed: ${recovered.records.length}/${DOTS}, duplicates=${]ºb«