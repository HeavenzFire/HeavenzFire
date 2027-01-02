'use strict';
// Visible console seat runner: up to 48 GPT seats in ONE console view.
// Real work only, no zombies: a seat is "running" only while it holds an
// acked job; idle seats say idle. Each task is split into 3 blind sub-jobs
// (ternary triad); consensus any -1 reject / any 0 unknown / else +1.
// Backend: Zachary's EXISTING universal network — Inference Fabric
// http://127.0.0.1:11820/v1 (canonical, OpenAI-compatible, loopback-only,
// no provider key; gateway facade 11800, Ollama/llama.cpp behind it).
// Override HEAVENZFIRE_AI_BASE_URL / HEAVENZFIRE_AI_MODEL. A key is only
// required for a non-loopback base (HEAVENZFIRE_API_KEY or OPENAI_API_KEY,
// env only, never logged/ledger); missing then => honest vote 0.
// Honest limit: no custom/owner key unlocks OpenAI GPT — fabric serves
// local models (heavenzfire-unified etc.), provider cannot revoke it.
// Checkpoint/resume: atomic JSON state;
// running jobs return to pending on resume, completed ids never re-run.
// Scope gate: a task naming a target needs owner scope (tool-adapters).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { consensus, verifyScope } = require('./tool-adapters.cjs');
const { canonicalPrompt, parseVote } = require('./ternary-bridge.cjs');

const MAX_SEATS = 48;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const now = () => new Date().toISOString();

function clampSeats(n) {
  const v = Math.floor(Number(n) || 1);
  if (v < 1) return 1;
  return Math.min(v, MAX_SEATS);
}

const DEFAULT_BASE = 'http://127.0.0.1:11820/v1';
function baseUrl(env) { return (env.HEAVENZFIRE_AI_BASE_URL || DEFAULT_BASE).replace(/\/$/, ''); }
function isLoopbackBase(env) {
  try { return ['127.0.0.1', 'localhost', '::1'].includes(new URL(baseUrl(env)).hostname); }
  catch { return false; }
}
function apiKey(env) { return env.HEAVENZFIRE_API_KEY || env.OPENAI_API_KEY || null; }
async function defaultTransport(seat, model, prompt, key, env = process.env) {
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const res = await fetch(baseUrl(env) + '/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(120000),
    headers,
    body: JSON.stringify({ model, temperature: 0, messages: [{ role: 'user', content: prompt }] }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('fabric_http_' + res.status);
  return j.choices?.[0]?.message?.content || '';
}

class SeatRunner {
  constructor(opts = {}) {
    this.seatCount = clampSeats(opts.seats ?? MAX_SEATS);
    this.env = opts.env || process.env;
    this.transport = opts.transport || defaultTransport;
    this.model = this.env.HEAVENZFIRE_AI_MODEL || this.env.OPENAI_MODEL || 'heavenzfire-unified';
    this.base = baseUrl(this.env);
    this.statePath = opts.statePath || null;
    this.artifactDir = opts.artifactDir || null;
    this.onEvent = opts.onEvent || (() => {});
    this.seats = Array.from({ length: this.seatCount }, (_, i) => ({
      id: 'gpt-' + String(i + 1).padStart(2, '0'), status: 'idle', job: null, done: 0 }));
    this.queue = [];            // pending sub-jobs {taskId, slot, prompt, target, scope}
    this.tasks = new Map();     // id -> {id,prompt,votes:[],status,ternary,artifact}
    this.ledger = [];
    this.ledgerHead = '0'.repeat(64);
    this.counts = { enqueued: 0, acked: 0, completedJobs: 0, artifacts: 0, tasksDone: 0 };
    this.stopped = false;
  }

  log(type, data) {
    const e = { ts: now(), type, prev: this.ledgerHead, ...data };
    e.hash = sha(JSON.stringify(e));
    this.ledgerHead = e.hash;
    this.ledger.push(e);
    this.onEvent(e, this);
    return e;
  }

  enqueue(task) {
    const id = String(task.id || sha(task.prompt).slice(0, 16));
    if (this.tasks.has(id)) return { id, duplicate: true };
    const rec = { id, prompt: String(task.prompt || ''), target: task.target || null,
      votes: [], status: 'queued', ternary: null, artifact: null };
    this.tasks.set(id, rec);
    if (rec.target) {
      const gate = verifyScope(task.scope, rec.target, null);
      if (!gate.ok) {
        rec.status = 'rejected'; rec.ternary = -1;
        this.log('scope_reject', { task: id, target: rec.target, reason: gate.reason, ternary: -1 });
        this.counts.tasksDone++;
        return { id, rejected: gate.reason };
      }
    }
    for (let slot = 0; slot < 3; slot++)
      this.queue.push({ taskId: id, slot, prompt: rec.prompt });
    this.counts.enqueued++;
    this.log('enqueue', { task: id, subjobs: 3, prompt_hash: sha(rec.prompt) });
    this.checkpoint();
    return { id };
  }

  async runJob(seat, job) {
    seat.status = 'running'; seat.job = job.taskId + '#' + job.slot;
    this.counts.acked++;
    this.log('ack', { seat: seat.id, task: job.taskId, slot: job.slot });
    const key = apiKey(this.env);
    let vote;
    if (!key && !isLoopbackBase(this.env)) {
      vote = { vote: 0, claim: '', evidence: '', reason: 'key_not_configured_for_nonloopback_base' };
    } else {
      try {
        const text = await this.transport(seat, this.model, canonicalPrompt(job.prompt), key, this.env);
        vote = parseVote(text);
      } catch (e) {
        vote = { vote: 0, claim: '', evidence: '', reason: String(e.message || e).slice(0, 160) };
      }
    }
    const rec = this.tasks.get(job.taskId);
    rec.votes[job.slot] = { seat: seat.id, ...vote };
    seat.done++; seat.status = 'idle'; seat.job = null;
    this.counts.completedJobs++;
    this.log('job_done', { seat: seat.id, task: job.taskId, slot: job.slot, vote: vote.vote,
      reason: vote.reason || null, evidence_hash: sha(vote.claim + '|' + vote.evidence) });
    if (rec.votes.filter(Boolean).length === 3 && rec.status !== 'done') this.finishTask(rec);
    this.checkpoint();
  }

  finishTask(rec) {
    rec.ternary = consensus(rec.votes.map(v => v.vote));
    rec.status = 'done';
    const artifact = { task: rec.id, prompt_hash: sha(rec.prompt), ternary: rec.ternary,
      votes: rec.votes, model: this.model, finished: now() };
    artifact.hash = sha(JSON.stringify(artifact));
    rec.artifact = artifact;
    this.counts.artifacts++; this.counts.tasksDone++;
    if (this.artifactDir) {
      fs.mkdirSync(this.artifactDir, { recursive: true });
      fs.writeFileSync(path.join(this.artifactDir, rec.id + '.json'), JSON.stringify(artifact, null, 2));
    }
    this.log('artifact', { task: rec.id, ternary: rec.ternary, artifact_hash: artifact.hash });
  }

  // Continuous: seats pull until queue empty (or stop()). With
  // opts.pollMs, keeps polling for newly enqueued work until stop().
  async run(opts = {}) {
    const worker = async seat => {
      while (!this.stopped) {
        const job = this.queue.shift();
        if (!job) {
          if (!opts.pollMs) return;
          await new Promise(r => setTimeout(r, opts.pollMs));
          continue;
        }
        await this.runJob(seat, job);
      }
    };
    await Promise.all(this.seats.map(worker));
    this.checkpoint();
    return this.report();
  }

  stop() { this.stopped = true; }

  checkpoint() {
    if (!this.statePath) return null;
    const state = { version: 1, saved: now(), seatCount: this.seatCount,
      queue: this.queue, counts: this.counts, ledgerHead: this.ledgerHead,
      ledger: this.ledger.slice(-500),
      tasks: [...this.tasks.values()].map(t => ({ ...t })) };
    fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
    const tmp = this.statePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, this.statePath);   // atomic
    return state;
  }

  static resume(opts = {}) {
    const r = new SeatRunner(opts);
    if (!opts.statePath || !fs.existsSync(opts.statePath)) return r;
    const s = JSON.parse(fs.readFileSync(opts.statePath, 'utf8'));
    r.counts = s.counts; r.ledgerHead = s.ledgerHead; r.ledger = s.ledger || [];
    for (const t of s.tasks) r.tasks.set(t.id, t);
    // Pending sub-jobs resume; slots already voted are never re-run.
    r.queue = (s.queue || []).filter(j => {
      const t = r.tasks.get(j.taskId);
      return t && t.status !== 'done' && !t.votes[j.slot];
    });
    // Tasks whose sub-jobs were in-flight at crash: re-queue missing slots.
    for (const t of r.tasks.values()) {
      if (t.status === 'done' || t.status === 'rejected') continue;
      for (let slot = 0; slot < 3; slot++)
        if (!t.votes[slot] && !r.queue.some(j => j.taskId === t.id && j.slot === slot))
          r.queue.push({ taskId: t.id, slot, prompt: t.prompt });
    }
    r.log('resume', { pending: r.queue.length, tasks: r.tasks.size });
    return r;
  }

  report() {
    const done = [...this.tasks.values()].filter(t => t.status === 'done' || t.status === 'rejected');
    return { seats: this.seatCount, ...this.counts,
      running: this.seats.filter(s => s.status === 'running').length,
      idle: this.seats.filter(s => s.status === 'idle').length,
      ternary: { '+1': done.filter(t => t.ternary === 1).length,
        '0': done.filter(t => t.ternary === 0).length,
        '-1': done.filter(t => t.ternary === -1).length },
      ledgerEntries: this.ledger.length, ledgerHead: this.ledgerHead,
      keyConfigured: Boolean(apiKey(this.env)), base: this.base, model: this.model,
      backend: isLoopbackBase(this.env) ? 'heavenzfire-fabric-local' : 'remote-openai-compatible' };
  }

  // One visible console view: all seats, queue, counts. No hidden state.
  renderConsole() {
    const r = this.report();
    const lines = [`HeavenzFire seat console  seats=${r.seats} running=${r.running} idle=${r.idle} ` +
      `queue=${this.queue.length} acked=${r.acked} jobs=${r.completedJobs} artifacts=${r.artifacts} ` +
      `ternary +1:${r.ternary['+1']} 0:${r.ternary['0']} -1:${r.ternary['-1']} backend=${r.backend} model=${r.model} key=${r.keyConfigured ? 'set' : (r.backend === 'heavenzfire-fabric-local' ? 'not-required(loopback fabric)' : 'MISSING(honest 0)')}`];
    for (let i = 0; i < this.seats.length; i += 4) {
      lines.push(this.seats.slice(i, i + 4).map(s =>
        `${s.id}:${s.status === 'running' ? 'RUN ' + s.job : 'idle'}(${s.done})`.padEnd(28)).join(''));
    }
    return lines.join('\n');
  }
}

// Spin N seats on real queued work and measure. Transport is injectable;
// default is live GPT (needs key). Local deterministic transport measures
// the pipeline only and is labeled as such — never claimed as GPT.
async function measure(opts = {}) {
  const seats = clampSeats(opts.seats ?? MAX_SEATS);
  const taskCount = opts.tasks ?? 16;   // 16 tasks x 3 slots = 48 sub-jobs
  const r = new SeatRunner({ seats, env: opts.env, transport: opts.transport,
    statePath: opts.statePath, artifactDir: opts.artifactDir });
  for (let i = 0; i < taskCount; i++)
    r.enqueue({ id: 'measure-' + i, prompt: 'Verify: ' + i + ' + ' + i + ' = ' + (2 * i) });
  const t0 = process.hrtime.bigint();
  const rep = await r.run();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ...rep, tasks: taskCount, subjobs: taskCount * 3, wallMs: Math.round(ms),
    jobsPerSec: Math.round((rep.completedJobs / (ms / 1000)) * 10) / 10,
    live: Boolean(opts.transport) ? false : true, // default transport = live fabric/remote call
    console: r.renderConsole() };
}

module.exports = { SeatRunner, measure, clampSeats, MAX_SEATS, DEFAULT_BASE, baseUrl, isLoopbackBase };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const statePath = get('--state', path.join(__dirname, '.seat-runner-state.json'));
  const artifactDir = get('--artifacts', path.join(__dirname, '.seat-artifacts'));
  (async () => {
    if (args.includes('--measure')) {
      const local = args.includes('--local');
      const transport = local ? async (seat, model, prompt) =>
        JSON.stringify({ vote: 1, claim: 'local-pipeline', evidence: sha(prompt).slice(0, 12) }) : undefined;
      const env = local ? {} : process.env;
      const m = await measure({ seats: Number(get('--seats', 48)), env, transport, statePath, artifactDir });
      console.log(m.console);
      console.log(JSON.stringify({ ...m, console: undefined }, null, 2));
      return;
    }
    const r = SeatRunner.resume({ seats: Number(get('--seats', 48)), statePath, artifactDir,
      onEvent: () => { if (args.includes('--watch')) { process.stdout.write('\x1b[2J\x1b[H' + r.renderConsole() + '\n'); } } });
    const prompt = get('--enqueue', null);
    if (prompt) r.enqueue({ prompt, target: get('--target', null) });
    console.log(r.renderConsole());
    const rep = await r.run({ pollMs: args.includes('--continuous') ? 1000 : 0 });
    console.log(r.renderConsole());
    console.log(JSON.stringify(rep, null, 2));
  })().catch(e => { console.error(e.message); process.exit(1); });
}
